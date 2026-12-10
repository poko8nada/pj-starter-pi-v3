# Work rules

Follow these rules when performing the work. Implementations that do not adhere to them will not be accepted.

## Structure

### Features

A feature is usually a dir, and its files follow the concern they serve.

| the thing                            | where it lives                           |
| ------------------------------------ | ---------------------------------------- |
| a file                               | the dir of the concern the feature needs |
| a unit test file                     | beside the file it tests                 |
| a feature's `index`                  | the feature's root                       |
| a feature whose files are very few   | flat at its root                         |
| a feature that outgrows its flat set | `dirs`, one per concern                  |

The way in is one: the rest of the project comes in through the feature's `index` at its root.

### Reuse and placement

- Look before adding.
  - Check shared directories and features that handle the same concern.
  - **Search by behavior, not just by name.**
- Reuse or extract.
  - Reuse a shared part as-is if its behavior and assumptions fit.
  - Extract from a feature only if both features need the same rule or contract and should change together.
  - Keep feature-specific behavior local. Similar code alone is not enough.
- Place newly shared parts.
  1. Use an appropriate shared directory, or create one if it fits the project structure.
  2. Otherwise, use the consumers' nearest common parent directory.
  3. Use the project root as a last resort.
- Recheck when usage changes.
  - Count consuming features, not references.
  - If only one feature still uses the part, move it into that feature.
  - If nothing uses it, remove it.

For fixture and double placement, see **Test → Fixture or double**.

## Coding

### Basic rules

1. Define the types **beforehand**. Also, specify the return types for functions.
2. When function's return value is a state or occurs at an I/O boundary:
   - Represent them as an object (such as `Result`) to facilitate testing.
3. **Avoid storing values that can be derived;** keep the use of hardcoded values to a minimum.
4. Do not mix pure calculation with side effects in the same function.
5. Prefer **dependency injection (DI)** or a thin adapter that can be faked.
6. Follow **Structure → Reuse and placement** when adding or reusing parts.
7. **Keep existing tests consistent with the implementation:** update or remove them as part of the same change. Follow the Test rules when adding new tests.
8. Docs and comments should follow the implementation.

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

**When adding a test for your own changes, identify an important failure it would catch that existing tests do not. Do not add a test that merely mirrors the implementation.**

### Basic rules

- A case is `(happy|error|empty|boundary) <given> → <result>`.
- `<given>` names a premise that can be built one way.
- `(empty)` is for the empty input or the empty result.

### Unit test

1. Test case
   - **One case tests one risk or one concern.** Split a case that can fail for two independent reasons.
   - Pure logic, values that have behaviors. Happy and common error paths.
     - Calculation errors, missed conditional branches, and flawed exception handling
     - Especially, right around the boundary values for the types or logic.
   - Be order-independent and safe to run in parallel.
2. Not to test
   - Simple primitive, bool, order, or presence/absence.
     - Especially, proof of what has been added, changed, and what no longer exists.
   - Determine the correctness of a state or process—or whether an error has occurred—by inspecting a returned string.
     - **Inspecting a string is fundamentally different from checking the actual state.**
   - Premise the types, the spec, the schema or a DB constraint already guarantees is not reproduced in a test.
   - Items already verified by existing tests (and thus redundant)
   - Behaviors that is unlikely to happen, and whose breakage nobody would notice

### Integration test

1. Test case
   - Only data transfer and sequencing (including I/O).
   - Data type mismatches, discrepancies in field names, and issues with invocation order or integration.
   - **A case that walks several states asserts the hand-off and that what it carries survives.** The detail of each part, and the branch that decides it, belongs to the test of that part.
   - **Test I/O within a single feature through its entry point, in a test file at the feature root (`index.test.ts`, etc.).**
   - Place tests that span multiple features in their nearest common parent dir, which may be the project root.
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

1. Follow any applicable rules in `rules/`.
2. When editing, preserve the document's structure and formatting unless the change requires otherwise.
   - Keep heading levels, section order, and list style consistent.
3. Use the simplest format that fits the content.
   - Use headings up to level 4 to group related topics.
   - Keep sentences short, with one instruction per item.
   - Nest details and exceptions under the rule they qualify.
   - Use bullets for unordered items and numbered lists for steps or priorities.
   - Use short tables for consistent mappings and fenced code blocks for code.
4. Use bold only for instructions readers must not miss, not for headings or list labels.
