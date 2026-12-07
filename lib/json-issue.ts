import { printParseErrorCode, visit } from "jsonc-parser";
import type { JSONVisitor } from "jsonc-parser";

export type JsonIssue = {
  offset: number;
  length: number;
  line: number;
  column: number;
  message: string;
  canRemoveTrailingComma: boolean;
};

const messages: Record<string, string> = {
  PropertyNameExpected: "Enter a property name in double quotes.",
  ValueExpected: "Enter a JSON value here.",
  ColonExpected: "Add a colon after the property name.",
  CommaExpected: "Separate values with a comma.",
  CloseBraceExpected: "Close the object with a }.",
  CloseBracketExpected: "Close the array with a ].",
  EndOfFileExpected: "Remove the extra content after the JSON value.",
  InvalidCommentToken: "JSON does not allow comments. Remove the comment to continue.",
  UnexpectedEndOfString: "Close the string with a double quote.",
  InvalidEscapeCharacter: "Use a valid JSON escape sequence.",
  InvalidNumberFormat: "Enter a valid JSON number.",
};

export function describeJsonIssue(input: string): JsonIssue | null {
  const errors: JsonIssue[] = [];
  const visitor: JSONVisitor = {
    onError(code, offset, length, line, column) {
      if (errors.length) return;
      const type = printParseErrorCode(code);
      const closing = input[offset];
      const before = input.slice(0, offset).trimEnd();
      const canCheckTrailing = (type === "PropertyNameExpected" || type === "ValueExpected")
        && (closing === "}" || closing === "]") && before.endsWith(",");
      if (canCheckTrailing) {
        const commaOffset = before.length - 1;
        try {
          JSON.parse(input.slice(0, commaOffset) + input.slice(commaOffset + 1));
          const lines = input.slice(0, commaOffset).split(/\r\n?|\n/);
          errors.push({
            offset: commaOffset, length: 1, line: lines.length, column: lines[lines.length - 1].length + 1,
            message: "Remove the comma after the last item.", canRemoveTrailingComma: true,
          });
          return;
        } catch {
          // When other errors remain, show the parser's first diagnostic.
        }
      }
      errors.push({
        offset, length, line: line + 1, column: column + 1,
        message: messages[type] ?? "Check the JSON syntax at this position.",
        canRemoveTrailingComma: false,
      });
    },
  };
  try {
    visit(input, visitor, { disallowComments: true, allowTrailingComma: false, allowEmptyContent: false });
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
  }
  return errors[0] ?? null;
}
