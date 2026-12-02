import { expect, test } from "vitest";
import { greet } from "./greet";

test("greet は名前を入れたあいさつを返す", () => {
  expect(greet("shared-workflows")).toBe("Hello, shared-workflows!");
});
