# Plan design

The code rules the plan's `Files`, `Types`, `Steps` and `Verify` follow.

## Structure

A feature is a dir, and its files follow the concern they serve.

### Where a file is

| the thing                            | where it lives                           |
| ------------------------------------ | ---------------------------------------- |
| a file                               | the dir of the concern the feature needs |
| a test file                          | beside the file it tests                 |
| a feature's `index`                  | the feature's root                       |
| a feature whose files are very few   | flat at its root                         |
| a feature that outgrows its flat set | `dirs`, one per concern                  |

The way in is one: the rest of the project comes in through the feature's `index` at its root.

### A double or a fixture

| the thing                                      | where it lives                                          |
| ---------------------------------------------- | ------------------------------------------------------- |
| a new double or fixture                        | a file, at the root of the feature whose shape it holds |
| a fixture for a shape the feature does not own | `test/`                                                 |

- A shape the feature does not own: the host, the OS, or a format several units share.
- `test/` is shared, not the harness's own, and a project may keep its own files there.
- Name a fixture `<name>.fixture.ts`, wherever it sits. A helper that is not a double keeps its own name.
- Say how a double or a fixture behaves when it is run outside its test: refuse, do not hang.

## Coding Standards

1. **Avoid storing values that can be derived;** keep the use of hardcoded values to a minimum.
2. Do not mix pure calculation with side effects in the same function.
3. **Prefer dependency injection (DI)** or a thin adapter that can be faked.

## Type rules

How a declaration is written.

| the declaration                        | what it holds                                                           |
| -------------------------------------- | ----------------------------------------------------------------------- |
| a state                                | a discriminated union, never a combination of optionals                 |
| a `switch` over a union                | exhaustive: the last branch assigns to `never`, and it has no `default` |
| a field                                | `readonly`                                                              |
| an array                               | `readonly T[]`                                                          |
| an argument object                     | not written to                                                          |
| a constraint the compiler cannot check | one factory, and the check inside it                                    |
| a failure                              | a state or a throw, never a silent success                              |

Notes:

- A constraint the compiler cannot check: a brand, a template literal built from a runtime string, or a value that must be validated.
- Assertions are a last resort. Prefer type guards, generics, or overloads first
  1. Allowed with suppression comment and `Reason: <日本語>`
     - After runtime validation at boundaries (`JSON.parse`, `fetch`)
     - DOM access with a known element type (handle `null`)
     - Wrong third-party typings
     - Partial mocks for testing
  2. Never
     - `as any`, `as unknown as T`
     - Asserting what may not hold at runtime

## Error

- At the boundary, verify that both internal and external are as expected; if they differ, throw an error.
- Catch error at the outer layer or I/O, and convert them into logs or responses based on their kind.

## Test cases

The cases a test file carries, and what they must hold.

### A case

- A case is `<prefix>: (happy|error|empty|boundary) <given> → <result>`.
- Each `Add`, `Update` and `Drop` line's result is one of those cases.
- A case keeps its step's prefix.
- A `<given>` names a premise that can be built one way.

Notes:

- Do not test simple primitive, bool, order, or presence/absence.
- Test right around the boundary values for the types or logic.
- Avoid mutating global/external state (env, `Date`, `fetch`, etc.) directly in tests.
  - If global mocking is unavoidable, use the framework's auto-restoring helpers (e.g. `vi.stubGlobal`) and keep the scope minimal.
  - Never leave modified globals behind: tests must be order-independent and safe to run in parallel.

### What is not a case

- A premise the types, the spec, the schema or a DB constraint already guarantees is not reproduced in a test.
- A boundary value is not a test of its own.
- A behaviour that is unlikely to happen, and whose breakage nobody would notice, is not tested.
- A mock whose shape is guessed is not made, and not tested.

### A mock and dummy data

- A mock is made only where the outside gives the types of its input and its output.
- Dummy data comes from a factory function, not from a literal written at each test.
