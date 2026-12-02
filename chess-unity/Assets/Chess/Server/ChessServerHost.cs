using System;
using System.IO;
using System.Threading;
using UnityEngine;

namespace RaceLab.Chess.Server
{
    // The engine scene's only component: it starts the HTTP server and, when asked to, quits once
    // standard input closes, so the engine ends together with the process that started it.
    public sealed class ChessServerHost : MonoBehaviour
    {
        private const int DefaultPort = 3100;
        private const string PortArgument = "-chess-port";
        private const string QuitOnStdinEofArgument = "-quit-on-stdin-eof";

        private ChessHttpServer server;
        private volatile bool stdinClosed;

        private void Start()
        {
            Application.runInBackground = true;
            Application.targetFrameRate = 10;
            int port = ReadPort(Environment.GetCommandLineArgs());
            server = new ChessHttpServer(new ChessApi(), port);
            server.Start();
            Console.WriteLine($"chess engine listening on http://127.0.0.1:{port}");
            if (Array.IndexOf(Environment.GetCommandLineArgs(), QuitOnStdinEofArgument) >= 0) WatchStdin();
        }

        private void Update()
        {
            if (stdinClosed) Application.Quit();
        }

        private void OnApplicationQuit()
        {
            server?.Stop();
        }

        private void WatchStdin()
        {
            var watcher = new Thread(() =>
            {
                try
                {
                    using (Stream input = Console.OpenStandardInput())
                    {
                        var buffer = new byte[256];
                        while (input.Read(buffer, 0, buffer.Length) > 0) { }
                    }
                }
                catch (Exception)
                {
                    // An unreadable input counts as closed.
                }
                stdinClosed = true;
            }) { IsBackground = true, Name = "chess-stdin" };
            watcher.Start();
        }

        private static int ReadPort(string[] arguments)
        {
            int index = Array.IndexOf(arguments, PortArgument);
            if (index < 0 || index + 1 >= arguments.Length) return DefaultPort;
            return int.TryParse(arguments[index + 1], out int port) && port > 0 && port <= 65535 ? port : DefaultPort;
        }
    }
}
