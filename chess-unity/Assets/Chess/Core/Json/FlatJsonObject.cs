using System.Collections.Generic;
using System.Globalization;
using System.Text;

namespace RaceLab.Chess.Json
{
    // Reads one JSON object whose values are strings, booleans, numbers or null. Nested objects and
    // arrays are refused: the request bodies of the chess API never carry them.
    public sealed class FlatJsonObject
    {
        private readonly Dictionary<string, object> fields;

        private FlatJsonObject(Dictionary<string, object> fields)
        {
            this.fields = fields;
        }

        public bool Has(string name) => fields.ContainsKey(name);

        // A field that is absent or null reads as null; a field of another type is reported as invalid.
        public bool TryGetOptionalString(string name, out string value)
        {
            value = null;
            if (!fields.TryGetValue(name, out object raw) || raw == null) return true;
            value = raw as string;
            return value != null;
        }

        public static bool TryParse(string text, out FlatJsonObject result)
        {
            result = null;
            if (text == null) return false;
            var reader = new Reader(text);
            Dictionary<string, object> parsed = reader.ReadDocument();
            if (parsed == null) return false;
            result = new FlatJsonObject(parsed);
            return true;
        }

        private sealed class Reader
        {
            private static readonly object Invalid = new object();
            private readonly string text;
            private int index;

            public Reader(string text)
            {
                this.text = text;
            }

            public Dictionary<string, object> ReadDocument()
            {
                Dictionary<string, object> result = ReadObject();
                SkipWhitespace();
                return result != null && index == text.Length ? result : null;
            }

            private Dictionary<string, object> ReadObject()
            {
                var result = new Dictionary<string, object>();
                if (!Expect('{')) return null;
                if (Expect('}')) return result;
                do
                {
                    string key = ReadString();
                    if (key == null || !Expect(':')) return null;
                    object value = ReadValue();
                    if (value == Invalid) return null;
                    result[key] = value;
                } while (Expect(','));
                return Expect('}') ? result : null;
            }

            private object ReadValue()
            {
                SkipWhitespace();
                if (index >= text.Length) return Invalid;
                char first = text[index];
                if (first == '"') return (object)ReadString() ?? Invalid;
                if (ReadLiteral("true")) return true;
                if (ReadLiteral("false")) return false;
                if (ReadLiteral("null")) return null;
                return ReadNumber();
            }

            private object ReadNumber()
            {
                int start = index;
                while (index < text.Length && "+-0123456789.eE".IndexOf(text[index]) >= 0) index++;
                string number = text.Substring(start, index - start);
                bool ok = double.TryParse(number, NumberStyles.Float, CultureInfo.InvariantCulture, out double value);
                return ok && number.Length > 0 ? (object)value : Invalid;
            }

            private bool ReadLiteral(string literal)
            {
                if (string.CompareOrdinal(text, index, literal, 0, literal.Length) != 0) return false;
                index += literal.Length;
                return true;
            }

            private string ReadString()
            {
                SkipWhitespace();
                if (index >= text.Length || text[index] != '"') return null;
                index++;
                var value = new StringBuilder();
                while (index < text.Length)
                {
                    char symbol = text[index++];
                    if (symbol == '"') return value.ToString();
                    if (symbol < ' ') return null;
                    if (symbol != '\\') { value.Append(symbol); continue; }
                    if (!ReadEscape(value)) return null;
                }
                return null;
            }

            private bool ReadEscape(StringBuilder value)
            {
                if (index >= text.Length) return false;
                char code = text[index++];
                switch (code)
                {
                    case '"': value.Append('"'); return true;
                    case '\\': value.Append('\\'); return true;
                    case '/': value.Append('/'); return true;
                    case 'b': value.Append('\b'); return true;
                    case 'f': value.Append('\f'); return true;
                    case 'n': value.Append('\n'); return true;
                    case 'r': value.Append('\r'); return true;
                    case 't': value.Append('\t'); return true;
                    case 'u':
                        if (index + 4 > text.Length) return false;
                        if (!int.TryParse(text.Substring(index, 4), NumberStyles.HexNumber, CultureInfo.InvariantCulture, out int unit)) return false;
                        value.Append((char)unit);
                        index += 4;
                        return true;
                    default:
                        return false;
                }
            }

            private bool Expect(char symbol)
            {
                SkipWhitespace();
                if (index >= text.Length || text[index] != symbol) return false;
                index++;
                return true;
            }

            private void SkipWhitespace()
            {
                while (index < text.Length && char.IsWhiteSpace(text[index])) index++;
            }
        }
    }
}
