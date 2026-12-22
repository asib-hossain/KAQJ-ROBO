import { describe, expect, it } from "vitest";

import { LibsqlError } from "@libsql/client";
import { DrizzleQueryError } from "drizzle-orm";

import { isUniqueConstraintError } from "@/db/queries/hardware-profiles";

/**
 * Regression tests for unique-constraint detection (follow-up Fix 2).
 *
 * The real drizzle + libSQL stack nests the SQLite error:
 *   DrizzleQueryError ("Failed query: …" — message never mentions UNIQUE)
 *     → LibsqlError ("SQLITE_CONSTRAINT: UNIQUE constraint failed: …")
 *       → SqliteError (code "SQLITE_CONSTRAINT_UNIQUE")
 * so detection must walk `cause` links — with cycle protection and a depth
 * bound — while never classifying unrelated database failures as conflicts.
 */

const UNIQUE_MESSAGE =
  "UNIQUE constraint failed: hardware_profiles.name, hardware_profiles.version";

const libsqlUniqueError = () =>
  new LibsqlError(
    `SQLITE_CONSTRAINT: ${UNIQUE_MESSAGE}`,
    "SQLITE_CONSTRAINT",
    undefined,
    2067,
  );

/** The exact three-level chain the installed drizzle/libSQL stack produces. */
const drizzleWrappedUniqueError = () =>
  new DrizzleQueryError(
    'insert into "hardware_profiles" ("name", "version", …) values (?, ?, …)',
    ["Atlas Mk4", 1],
    libsqlUniqueError(),
  );

const withCode = (message: string, code: string): Error =>
  Object.assign(new Error(message), { code });

const chained = (...errors: Error[]): Error =>
  errors.reduceRight<Error>(
    (inner, outer) => Object.assign(new Error(`wrapped: ${outer.message}`), { cause: inner }),
    errors[errors.length - 1]!,
  );

describe("isUniqueConstraintError — detection", () => {
  it("detects a direct SQLite/libSQL unique-constraint error", () => {
    expect(isUniqueConstraintError(libsqlUniqueError())).toBe(true);
    expect(
      isUniqueConstraintError(new Error(UNIQUE_MESSAGE)),
    ).toBe(true);
  });

  it("detects a unique error wrapped by Drizzle inside `cause`", () => {
    expect(isUniqueConstraintError(drizzleWrappedUniqueError())).toBe(true);
    expect(
      isUniqueConstraintError(
        chained(
          new Error("outermost wrapper"),
          new DrizzleQueryError("insert into …", [], libsqlUniqueError()),
        ),
      ),
    ).toBe(true);
  });

  it("detects the unambiguous SQLITE_CONSTRAINT_UNIQUE extended code", () => {
    expect(
      isUniqueConstraintError(withCode("constraint violation (rewritten)", "SQLITE_CONSTRAINT_UNIQUE")),
    ).toBe(true);
  });

  it("detects a unique error at the bottom of a long (but bounded) cause chain", () => {
    const deep = chained(
      ...Array.from({ length: 5 }, () => new Error("generic wrapper layer")),
      libsqlUniqueError(),
    );
    expect(isUniqueConstraintError(deep)).toBe(true);
  });
});

describe("isUniqueConstraintError — no false positives", () => {
  it("does not classify unrelated database errors as conflicts", () => {
    expect(isUniqueConstraintError(new Error("no such table: hardware_profiles"))).toBe(false);
    expect(
      isUniqueConstraintError(
        new DrizzleQueryError("select …", [], new LibsqlError("no such table: x", "SQLITE_TABLE_MISSING", undefined, 1)),
      ),
    ).toBe(false);
  });

  it("does not treat the ambiguous bare SQLITE_CONSTRAINT code as unique", () => {
    /* Bare SQLITE_CONSTRAINT also covers CHECK / NOT NULL / FOREIGN KEY. */
    expect(
      isUniqueConstraintError(withCode("NOT NULL constraint failed: t.col", "SQLITE_CONSTRAINT")),
    ).toBe(false);
    expect(
      isUniqueConstraintError(
        new DrizzleQueryError("insert into …", [], withCode("FOREIGN KEY constraint failed", "SQLITE_CONSTRAINT")),
      ),
    ).toBe(false);
  });

  it("only inspects Error objects, never raw strings or other values", () => {
    expect(isUniqueConstraintError(UNIQUE_MESSAGE)).toBe(false);
    expect(isUniqueConstraintError(null)).toBe(false);
    expect(isUniqueConstraintError(undefined)).toBe(false);
    expect(isUniqueConstraintError(42)).toBe(false);
    expect(isUniqueConstraintError({ message: UNIQUE_MESSAGE })).toBe(false);
  });
});

describe("isUniqueConstraintError — cycle safety and depth bound", () => {
  it("terminates on circular cause references without a unique error", () => {
    const a: Error = new Error("loop A");
    const b: Error = Object.assign(new Error("loop B"), { cause: a });
    (a as { cause?: unknown }).cause = b; /* a → b → a → … */

    expect(isUniqueConstraintError(a)).toBe(false);
    expect(isUniqueConstraintError(b)).toBe(false);
  });

  it("terminates safely when a unique error sits inside a cause cycle", () => {
    const unique = libsqlUniqueError();
    const loopA: Error = new Error("loop A");
    const loopB: Error = Object.assign(new Error("loop B"), { cause: loopA });
    (loopA as { cause?: unknown }).cause = loopB;
    /* Pull `unique` into the A → B → A cycle itself: traversal must still
     * terminate, and an entry point that reaches the cycle must detect the
     * unique error exactly once without spinning. */
    (unique as { cause?: unknown }).cause = loopA;
    const uniqueInCycleEntry: Error = Object.assign(new Error("entry"), { cause: unique });
    const plainCycleEntry: Error = Object.assign(new Error("entry"), { cause: loopB });

    expect(isUniqueConstraintError(uniqueInCycleEntry)).toBe(true);
    expect(isUniqueConstraintError(plainCycleEntry)).toBe(false);
  });

  it("respects the depth bound: unique errors beyond it are not chased", () => {
    /* 12 wrapper layers before the unique error — past the 10-hop bound. */
    const tooDeep = chained(
      ...Array.from({ length: 12 }, () => new Error("wrapper")),
      libsqlUniqueError(),
    );
    expect(isUniqueConstraintError(tooDeep)).toBe(false);
  });
});
