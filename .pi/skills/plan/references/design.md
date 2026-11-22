# Plan design

The code rules the plan's `Files`, `Types`, `Steps` and `Verify` follow.

## Structure

A feature is usually a dir, and its files follow the concern they serve.

| the thing                            | where it lives                           |
| ------------------------------------ | ---------------------------------------- |
| a file                               | the dir of the concern the feature needs |
| a test file                          | beside the file it tests                 |
| a feature's `index`                  | the feature's root                       |
| a feature whose files are very few   | flat at its root                         |
| a feature that outgrows its flat set | `dirs`, one per concern                  |

The way in is one: the rest of the project comes in through the feature's `index` at its root.

## Coding Standards

1. **Avoid storing values that can be derived;** keep the use of hardcoded values to a minimum.
2. Do not mix pure calculation with side effects in the same function.
3. **Prefer dependency injection (DI)** or a thin adapter that can be faked.
4. Refactor and use anything that already exists in the repository or can be shared and used by updating it.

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
  1. Allowed with suppression comment and `Reason: <日本語>` above it.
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

### Basic rules

- A case is `(happy|error|empty|boundary) <given> → <result>`.
- `<given>` names a premise that can be built one way.
- `(empty)` is for the empty input or the empty result.

### Unit test

1. Test case
   - Pure logic, values that have behaviors. Happy and common error paths.
     - Calculation errors, missed conditional branches, and flawed exception handling
     - Especially, right around the boundary values for the types or logic.
   - Be order-independent and safe to run in parallel.
2. Not to test
   - Simple primitive, bool, order, or presence/absence.
     - Especially, proof of what has been added, changed, and what no longer exists.
   - Premise the types, the spec, the schema or a DB constraint already guarantees is not reproduced in a test.
   - Items already verified by existing tests (and thus redundant)
   - Behaviors that is unlikely to happen, and whose breakage nobody would notice

### Integration test

1. Test case
   - Only data transfer and ordering, including the I/O.
     - Data type mismatches, discrepancies in field names, and issues with invocation order or integration.
   - They cannot be collocation style, so parent dir of the feature to be integrated or project root.
2. Not to test
   - Items already verified by existing tests (and thus redundant)
   - Senarios that is unlikely to happen, and whose breakage nobody would notice

### mock and dummy data

- A mock is made only where the outside gives the types of its input and its output.
- Dummy data comes from a factory function, not from a literal written at each test.
- Avoid mutating global/external state (env, `Date`, `fetch`, etc.) directly in tests.
  - If global mocking is unavoidable, use the framework's auto-restoring helpers (e.g. `vi.stubGlobal`) and keep the scope minimal.
- No using mock whose shape is guessed is not made, and not tested.

### double or fixture

- A shape the feature does not own: the host, the OS, or a format several units share.
- `test/` is shared, not the harness's own, and a project may keep its own files there.
- Name a fixture `<name>.fixture.ts`, wherever it sits. A helper that is not a double keeps its own name.
- Use fixtures when sharing the same prerequisites.
  - Initial test data, mock objects, fixed states for databases or files, and setup/teardown procedures performed before and after test execution.
- Say how a double or a fixture behaves when it is run outside its test: refuse, do not hang.

| the thing                                      | where it lives                                          |
| ---------------------------------------------- | ------------------------------------------------------- |
| a new double or fixture                        | a file, at the root of the feature whose shape it holds |
| a fixture for a shape the feature does not own | `test/`                                                 |
