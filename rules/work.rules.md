# Work rules

Follow these rules when performing the work. Implementations that do not adhere to them will not be accepted.

## Structure

### Features

A feature is usually a dir, and its files follow the concern they serve.

| the thing                            | where it lives                           |
| ------------------------------------ | ---------------------------------------- |
| a file                               | the dir of the concern the feature needs |
| a test file                          | beside the file it tests                 |
| a feature's `index`                  | the feature's root                       |
| a feature whose files are very few   | flat at its root                         |
| a feature that outgrows its flat set | `dirs`, one per concern                  |

The way in is one: the rest of the project comes in through the feature's `index` at its root.

### Shared with refactoring

If the your changes result in the creation of shared parts (components, scripts, types, fixtures, or similar items)

1. Group them into a single dir, following standard web-app project conventions.
2. If that is not feasible, consider placing them in a parent dir common to all the dirs that use these shared items.
3. If that is also not possible, place them directly under the project root.

Notes: If the your change results in an item no longer being shared (i.e., it is referenced by only one entity), **must transition it from a "shared" to a "colocated".**

## Coding

### Basic rules

1. Define the types **beforehand**. Also, specify the return types for functions.
2. **Avoid storing values that can be derived;** keep the use of hardcoded values to a minimum.
3. Do not mix pure calculation with side effects in the same function.
4. Prefer **dependency injection (DI)** or a thin adapter that can be faked.
5. Refactor and use anything that already exists in the repository or can be shared and used by updating it.
6. **Tests should always be created, updated, and deleted** at the same time as they are implemented.
7. Docs and comments should follow the implementation.

### Type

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
  1. Allowed only with the **owner's explicit approval**, recorded as an allow entry in
     `scripts/checks/suppression-check.json`, with a suppression comment and `Reason: <日本語>` above it.
     - After runtime validation at boundaries (`JSON.parse`, `fetch`)
     - DOM access with a known element type (handle `null`)
     - Wrong third-party typings
     - Partial mocks for testing
  2. Never
     - `as any`, `as unknown as T`
     - Asserting what may not hold at runtime

### Error

- At the boundary, verify that both internal and external are as expected; if they differ, throw an error.
- Catch error at the outer layer or I/O, and convert them into logs or responses based on their kind.

## Test

**Tests written by AI for one's own changes tend to simply mirror the implementation, so do NOT add them unless there is a specific reason to do so.**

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
   - Only data transfer and sequencing (including I/O).
     - **I/O testing for a single unit is performed in root of feature (index.test.ts, etc.)**
     - Entails multiple completely different features or upstream/downstream components.
     - Data type mismatches, discrepancies in field names, and issues with invocation order or integration.
     - When a function with an I/O, it should be tested via an entry-point test file.
   - They cannot be collocation style, so parent dir of the feature to be integrated or project root.
2. Not to test
   - Items already verified by existing tests (and thus redundant)
   - Senarios that is unlikely to happen, and whose breakage nobody would notice

### Mock and dummy data

- A mock is made only where the outside gives the types of its input and its output.
- Dummy data comes from a factory function, not from a literal written at each test.
- Avoid mutating global/external state (env, `Date`, `fetch`, etc.) directly in tests.
  - If global mocking is unavoidable, use the framework's auto-restoring helpers (e.g. `vi.stubGlobal`) and keep the scope minimal.
- No using mock whose shape is guessed is not made, and not tested.

### Fixture or double

- A fixture provides a shape the feature does not own: the host, the OS, or a format several units share.
- Where it lives follows its consumers, not the owner of the shape.

| the thing                                   | where it lives             |
| ------------------------------------------- | -------------------------- |
| a fixture one unit uses                     | beside that unit           |
| a fixture several units of one feature use  | the feature's root         |
| a fixture several features use              | `test/`                    |
| a fixture that fakes an OS or host boundary | `test/`, even for one unit |

- Colocated means beside the unit that uses it.
  When several units inside one feature share it, its colocated place is that feature's root.
- `test/` is for shared fixtures only, not one feature's own. The boundary exception above is the one case a single unit's fixture may sit there.
- The exception covers boundaries that are not a feature's: process, git, time, fs.
  Ask: if every feature were removed, would it still have a reason to exist? Yes → `test/`.
- Name a fixture `<name>.fixture.ts`, wherever it sits. A helper that is not a double keeps its own name.
- Use fixtures when sharing the same prerequisites.
  - Initial test data, mock objects, fixed states for databases or files, and setup/teardown procedures performed before and after test execution.
- Say how a double or a fixture behaves when it is run outside its test: refuse, do not hang.

## Docs

### Kinds

As a general rule, use English for docs intended for agents, and Japanese for docs intended for owner or human users.

- DEFINITION: Japanese
- ROADMAP: Japanese
- README: must have README and README.ja
- Harness docs (skills, rules, AGENTS): English
- Test description: Japanese
- Code comments: Japanese
- Others: following the general rule

### Writing

Markdown should always be structured; flat, unstructured prose is a poor approach.

1. Following specific rules if we have in `rules/`
2. Heading (up to level 4)
3. Bullet and numbered lists with indentation
4. Short tables
5. Code blocks using fence
6. Only a few bold
