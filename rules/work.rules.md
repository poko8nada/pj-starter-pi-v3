# Work rules

Follow these rules when performing the work. Implementations that do not adhere to them will not be accepted.

## Structure

### Modules

- A Module is an implementation unit with its own responsibility and public entry point. A Feature describes a user's goal, not a directory.
- Use the Capabilities in `DEFINITION.md` as a guide to Module size, not a one-to-one mapping. A Module can serve several Capabilities, and several Modules can provide one Capability. A directory for an internal step does not make a new Module.
- Put the Module's `index` at its root. If the Module has 10 files or fewer, including tests, keep them flat there. Otherwise, group files into directories by concern.

### Placement

- Keep a Module's own work inside that Module. For an independent responsibility, follow the project's layout. If the project has not decided where it belongs, **ask the owner, or make a suggestion.**
- Do not create a shared directory or move a part into its last consumer based on consumer count alone. Remove unused parts.

### Test files and support

| File                                         | Placement                                         |
| -------------------------------------------- | ------------------------------------------------- |
| Unit test                                    | Beside the source as `<name>.test.ts`             |
| Integration test                             | `index.test.ts` at the entry Module's root        |
| E2E test                                     | Project's E2E directory as `<name>.e2e.test.ts`   |
| Support for one test file                    | Beside that test file                             |
| Support for several test files in one Module | Module root                                       |
| Support for several Modules in one area      | `test-support/` under their nearest common parent |
| Support across areas                         | The project's shared test support location        |

- Place integration tests with the Module that provides the operation, even when it uses other Modules.
- Unit and integration tests may share `index.test.ts`. When splitting a mixed file, first move the integration tests to `<name>.integration.test.ts` and leave the unit tests in place.
- Split tests of the same type by what they verify, not to balance line counts.
  - Group integration scenarios by independent behavior in `<name>.integration.test.ts` files.
  - Only when unit tests alone exceed the file limit, group them by the pure logic they test in `<name>.unit.test.ts` files beside the source.
- Use the project's own area boundaries. If the project has not defined them, follow **Placement** rather than treating each Module or directory as an area.
- Place fixtures, doubles and helpers by actual use, including doubles for the OS or host. Create a shared test directory only when needed.
- Name every dedicated test support file `<name>.fixture.ts`, including helpers that are not doubles.

## Responsibility

### What belongs to a Module

- Would removing the Module leave no reason to keep the operation? Does the operation require that Module's specific rules? Either makes it internal to the Module.
- When adding an operation on something a Module already manages, add it to that Module.

### What stands on its own

A supporting Module need not provide a user-visible Capability of its own.
Treat it as independent, regardless of consumer count, if you can answer both questions concretely:

1. What rule or purpose remains if a particular caller goes away?
2. What operation can it provide without knowing the caller's internals?

### Public operations

- Check what the entry point exposes, not just the import path. Do not re-export internals that force callers to reconstruct the Module's operations.
- The Module that owns the data handles storage paths, formats, validation, reads and updates. Callers decide what to do with the result and when.
- When a Module manages an external tool, it builds arguments, interprets exit codes and validates and parses output. Callers supply the goal and conditions and receive validated results.

### Reuse and extraction

1. Before adding code or fixing duplication or hardcoding, search Modules and shared parts **by behavior, not just by name**.
2. Reuse an operation if its behavior and assumptions fit. If the responsible Module lacks the operation, add it there. Sharing a constant alone does not fix duplicated knowledge of the procedure.
3. Extract code to remove duplication only when several Modules need the same rule or contract and should change together. Similarity alone is not enough.

## Dependencies

### Imports and direction

- Use another Module only through its root `index`. Within a Module, internal files may import each other directly.
- Do not introduce dependency cycles.

### Injection and composition

- Inject a dependency when tests or execution environments need to substitute it. A thin adapter can serve as the injection point. Otherwise, direct imports are fine within the boundaries above.
- Wire injected dependencies at the application or Module entry point. Callers supply the dependencies a Module needs; the Module assembles its own internals.

## Coding

### Implementation and comments

- Avoid storing values that can be derived. Keep hardcoded values to a minimum.
- Do not mix pure calculations and side effects in one function.
- Write code comments in Japanese and keep them consistent with the implementation.

### Types and state

- Define types beforehand and specify function return types.
- Return an object (such as `Result`) when returning state or crossing an I/O boundary.

| the declaration                        | what it holds                                                 |
| -------------------------------------- | ------------------------------------------------------------- |
| a state                                | a discriminated union, never a combination of optionals       |
| a `switch` over a union                | exhaustive: list every case, omit `default`, and rely on lint |
| a field                                | `readonly`                                                    |
| an array                               | `readonly T[]`                                                |
| an argument object                     | not written to                                                |
| a constraint the compiler cannot check | one factory, and the check inside it                          |

- A constraint the compiler cannot check: a brand, a template literal built from a runtime string, or a value that must be validated.
- Assertions are a last resort. Prefer type guards, generics, or overloads first
  1. Allowed only with the **owner's explicit approval**, recorded as an allow entry in
     `tooling/config/suppression-check.json`, with a suppression comment and `Reason: <日本語>` above it.
     - After runtime validation at boundaries (`JSON.parse`, `fetch`)
     - DOM access with a known element type (handle `null`)
     - Wrong third-party typings
     - Partial mocks for testing
  2. Never
     - `as any`, `as unknown as T`
     - Asserting what may not hold at runtime

### Errors

- Represent failure as a state or throw an error. Never silently report success.
- At a boundary, check that internal and external values match expectations. Throw on a mismatch.
- Catch errors at the outer layer or I/O boundary and convert them into logs or responses according to their kind.

## Test

### Principles

The purpose of testing is to protect the behavior each Capability provides to its users, not the implementation behind it.

Integration and E2E tests are the primary means of verifying that behavior. Unit tests supplement them where individual rules would be inefficient to verify through those scenarios.

Keep only the tests needed to maintain those guarantees, not tests written solely to raise coverage or mutation scores.
Update or remove affected tests in the same change as the implementation.

### Integration and E2E tests

Verify each affected Capability in `DEFINITION.md` against the requirements agreed in the issue.

- Use integration tests through the public entry point by default.
  - Use E2E when the behavior requires the actual user environment, such as browser interactions or navigation.
- One case covers one scenario.
  - A scenario consists of a precondition, an operation and its expected outcome.
  - Check related effects together, including what must change and what must remain unchanged.
- Cover the following scenarios where applicable:
  - Successful use when the required conditions are met.
  - Refusal, error or guidance when they are not met.
  - Failure during the operation and any promised recovery.
- Separate scenarios when the expected behavior differs.
  - Distinguish changes in permissions, state transitions or external effects.
  - Different inputs, failure causes or internal paths alone do not justify separate scenarios.
- Maintain existing scenarios as requirements change.
  - Improve an existing scenario before adding another.
  - Consolidate scenarios that guarantee the same behavior without losing distinct checks.
  - Remove scenarios for behavior no longer required.

### Unit tests

Use unit tests only for pure logic that would be inefficient to verify through integration or E2E scenarios.

- Limit unit tests to:
  - Calculations and values at and immediately around boundaries.
  - Decisions involving combinations of conditions.
  - Transformations, filtering and removal.
  - Exceptional inputs in parsing, normalization and validation.
- One case covers one risk.
  - Split cases that can fail for independent reasons.
  - For transformations and removals, check what must survive as well as what must change.
- Do not test:
  - Simple assignments, delegation or internal call order.
  - Premises guaranteed by types, schemas or database constraints.
  - Failures already detected by integration or E2E tests.
- Maintain unit tests according to the risks they cover.
  - Improve existing inputs and assertions before adding a case.
  - Consolidate cases that detect the same failure, preserving any distinct guarantees.
  - Remove cases whose risk no longer exists or is covered elsewhere.

### Test writing

- Write test descriptions and comments in Japanese and keep them consistent with the tests.
- Use one `describe` level by default.
  - Integration: name the behavior provided to the user.
  - E2E: name the user's operation or goal.
  - Unit: name the function under test.
- Write `it` descriptions as `<condition or action> → <specific outcome>` without category prefixes.
  - Integration and E2E: summarize the scenario and its outcome, not every assertion.
  - Unit: specify the input condition and expected result.
- Use a table when only inputs and expected results vary.
  - Give each row a distinct name.
  - Keep cases separate if the body needs branching or the table hides the premise.
- Derive expectations independently of the logic and constants under test.
- Assert only the required outcome, but check it in full.
  - Check content, not just counts; ignore unspecified order without losing duplicates.
  - Check state and errors directly, not through status messages.
  - Check external calls or their count only when the contract requires them.

### Test data and doubles

- Keep cases independent and safe to run in parallel.
  - Use narrowly scoped, auto-restoring helpers for unavoidable global changes.
- Show decisive inputs in the case, not in factory defaults.
  - Use factories for incidental data and fixtures for shared setup, not assertions.
- Use real internal dependencies, even across Modules.
- Substitute external dependencies only when real execution is unsafe, costly, unreliable or impractical.
  - Simulate a Git failure to test recovery, but use real Git to test Git integration.
  - Create a mock only when the external source defines both input and output types.
- Doubles and fixtures must refuse use outside tests without hanging.

## Docs

### Language and coverage

Follow the applicable rules in `rules/` and keep documents consistent with the implementation.
By default, write in English for agents and in Japanese for the owner and other human readers.

- DEFINITION: follow the language and field conventions in [Definition format](definition.format.md).
- ROADMAP: Japanese
- README: must have README and README.ja
- Harness docs (skills, rules, AGENTS): English

### Editing

- Use an unchanged passage with the same purpose as a model for wording, sentence patterns and level of detail.
- Preserve heading levels, section order and list style unless the change requires otherwise.
- Compare the revised passage with the original in context.
  - Check who does what, when, in what order and under which conditions.
  - Keep requirements, exceptions and priorities intact unless the requested change affects them.
  - Do not move an instruction out of the step or branch where it applies.

### Writing

- Keep sentences short. Start an instruction with the action, not an announcement of what follows.
- Say what to check and what result to expect.
  - Instead of “Verify that the file was saved correctly,” write “Check that the saved file matches the original, including line endings.”
- Cut sentences that merely repeat the heading or introduce the next item.
- State each point once. Do not repeat a table row by row in prose.

### Structure and formatting

- Use the simplest format that fits the content. Use headings up to level 3. Use level 4 only when a section needs further subdivision.
- Use bullets for unordered items and numbered lists for steps or priorities.
- Keep one instruction per item. In a procedure, make each numbered step an action.
- Nest conditions, details, branches, exceptions and examples under the item they qualify.
  - Omit parent items that only introduce a list, such as “Check the following.”
  - Keep a short condition and its action together: “If the file exists, ask before overwriting it.”
- Use short tables for consistent mappings and fenced code blocks for code.
- Use bold only for instructions readers must not miss, not for headings or list labels.
