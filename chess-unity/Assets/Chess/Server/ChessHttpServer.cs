using System;
using System.IO;
using System.Net;
using System.Text;
using System.Threading;

namespace RaceLab.Chess.Server
{
    // Serves a ChessApi over HTTP on the loopback interface. GET /events is a server-sent event
    // stream with one "chess" event per state; every other request goes to the API.
    public sealed class ChessHttpServer
    {
        private const int BodyLimitBytes = 4096;
        private static readonly Encoding Utf8 = new UTF8Encoding(false);

        private readonly ChessApi api;
        private readonly HttpListener listener = new HttpListener();
        private Thread acceptThread;

        public ChessHttpServer(ChessApi api, int port)
        {
            this.api = api;
            listener.Prefixes.Add($"http://127.0.0.1:{port}/");
        }

        public void Start()
        {
            listener.Start();
            acceptThread = new Thread(AcceptLoop) { IsBackground = true, Name = "chess-http" };
            acceptThread.Start();
        }

        public void Stop()
        {
            try
            {
                listener.Stop();
                listener.Close();
            }
            catch (ObjectDisposedException)
            {
                // Already stopped.
            }
        }

        private void AcceptLoop()
        {
            while (listener.IsListening)
            {
                HttpListenerContext context;
                try
                {
                    context = listener.GetContext();
                }
                catch (Exception)
                {
                    return;
                }
                ThreadPool.QueueUserWorkItem(_ => Serve(context));
            }
        }

        private void Serve(HttpListenerContext context)
        {
            try
            {
                string path = context.Request.Url.AbsolutePath;
                if (context.Request.HttpMethod == "GET" && path == "/events") ServeEvents(context.Response);
                else ServeApi(context);
            }
            catch (Exception)
            {
                TryAbort(context.Response);
            }
        }

        private void ServeApi(HttpListenerContext context)
        {
            string body = ReadBody(context.Request);
            ApiResponse answer = body == null
                ? new ApiResponse(413, "{\"error\":\"body-too-large\"}")
                : api.Handle(context.Request.HttpMethod, context.Request.Url.AbsolutePath, body);
            byte[] bytes = Utf8.GetBytes(answer.Json);
            HttpListenerResponse response = context.Response;
            response.StatusCode = answer.Status;
            response.ContentType = "application/json; charset=utf-8";
            response.ContentLength64 = bytes.Length;
            response.OutputStream.Write(bytes, 0, bytes.Length);
            response.Close();
        }

        private static string ReadBody(HttpListenerRequest request)
        {
            using (var buffer = new MemoryStream())
            {
                var chunk = new byte[1024];
                int read;
                while ((read = request.InputStream.Read(chunk, 0, chunk.Length)) > 0)
                {
                    if (buffer.Length + read > BodyLimitBytes) return null;
                    buffer.Write(chunk, 0, read);
                }
                return Utf8.GetString(buffer.ToArray());
            }
        }

        private void ServeEvents(HttpListenerResponse response)
        {
            response.StatusCode = 200;
            response.ContentType = "text/event-stream";
            response.Headers["Cache-Control"] = "no-cache";
            response.SendChunked = true;
            Action<string> send = null;
            send = state =>
            {
                try
                {
                    byte[] frame = Utf8.GetBytes($"event: chess\ndata: {state}\n\n");
                    response.OutputStream.Write(frame, 0, frame.Length);
                    response.OutputStream.Flush();
                }
                catch (Exception)
                {
                    // The client went away: stop sending to it. Unsubscribe from another thread to
                    // leave the API's listener list alone while it is being walked.
                    ThreadPool.QueueUserWorkItem(_ => api.Unsubscribe(send));
                    TryAbort(response);
                }
            };
            api.Subscribe(send);
        }

        private static void TryAbort(HttpListenerResponse response)
        {
            try
            {
                response.Abort();
            }
            catch (Exception)
            {
                // Nothing more can be done for this response.
            }
        }
    }
}
