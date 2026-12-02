using System.Globalization;
using System.Text;

namespace RaceLab.Chess.Json
{
    // A small writer for compact JSON; the caller writes keys and values in order.
    public sealed class JsonWriter
    {
        private readonly StringBuilder text = new StringBuilder();
        private bool needsComma;

        public JsonWriter BeginObject() => Open('{');
        public JsonWriter EndObject() => Close('}');
        public JsonWriter BeginArray() => Open('[');
        public JsonWriter EndArray() => Close(']');

        public JsonWriter Key(string name)
        {
            Separate();
            AppendString(name);
            text.Append(':');
            needsComma = false;
            return this;
        }

        public JsonWriter Value(string value)
        {
            Separate();
            if (value == null) text.Append("null");
            else AppendString(value);
            needsComma = true;
            return this;
        }

        public JsonWriter Value(int value) => Raw(value.ToString(CultureInfo.InvariantCulture));

        public JsonWriter Value(bool value) => Raw(value ? "true" : "false");

        // Writes JSON text that the caller has already produced, such as a nested document.
        public JsonWriter RawValue(string json) => Raw(json);

        public JsonWriter Field(string name, string value) => Key(name).Value(value);
        public JsonWriter Field(string name, int value) => Key(name).Value(value);
        public JsonWriter Field(string name, bool value) => Key(name).Value(value);

        public override string ToString() => text.ToString();

        private JsonWriter Raw(string literal)
        {
            Separate();
            text.Append(literal);
            needsComma = true;
            return this;
        }

        private JsonWriter Open(char bracket)
        {
            Separate();
            text.Append(bracket);
            needsComma = false;
            return this;
        }

        private JsonWriter Close(char bracket)
        {
            text.Append(bracket);
            needsComma = true;
            return this;
        }

        private void Separate()
        {
            if (needsComma) text.Append(',');
        }

        private void AppendString(string value)
        {
            text.Append('"');
            foreach (char symbol in value)
            {
                switch (symbol)
                {
                    case '"': text.Append("\\\""); break;
                    case '\\': text.Append("\\\\"); break;
                    case '\n': text.Append("\\n"); break;
                    case '\r': text.Append("\\r"); break;
                    case '\t': text.Append("\\t"); break;
                    default:
                        if (symbol < ' ') text.Append("\\u").Append(((int)symbol).ToString("x4"));
                        else text.Append(symbol);
                        break;
                }
            }
            text.Append('"');
        }
    }
}
