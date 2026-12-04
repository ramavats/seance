/**
 * The séance, held off the main thread.
 *
 * This worker summons its own copy of the capsule, then runs the same
 * `compare` the CLI and the MCP server run: the capsule's own generators, seed
 * 42, the dead system's answers as the expectation (Requirement 2.2). It
 * reports each phase as it happens, so the page can show the run count climbing
 * and then the shrinking, rather than a spinner followed by an answer.
 *
 * No model is consulted and nothing but the capsule is fetched, which is why
 * the counterexample a judge sees in January is the one in the write-up.
 */
import { naive } from "../../examples/naive-cases.js";
import { compare, type CompareEvent } from "../../src/diff/compare.js";
import { summon } from "./capsule-client.js";
import { normaliseAnswers } from "./compare-view.js";
import { shouldReport, type SeanceMessage, type StartSeance } from "./seance-protocol.js";

/**
 * The worker's own global, narrowed to the two things this file uses.
 *
 * TypeScript types the ambient `self` as a window (the DOM library and the
 * worker library cannot both be loaded in one program), whose `postMessage`
 * takes a target origin. Rather than load a second library for the whole
 * project, the worker's contract is stated here.
 */
interface WorkerGlobal {
  postMessage(message: SeanceMessage): void;
  addEventListener(type: "message", listener: (event: MessageEvent<StartSeance>) => void): void;
}

const ctx = self as unknown as WorkerGlobal;

ctx.addEventListener("message", (event: MessageEvent<StartSeance>) => {
  void hold(event.data);
});

function post(message: SeanceMessage): void {
  ctx.postMessage(message);
}

async function hold(start: StartSeance): Promise<void> {
  try {
    const dead = await summon(start.capsuleId, start.base);
    const { outputs } = dead.manifest;

    const result = compare(dead, naive, {
      seed: start.seed,
      numRuns: start.numRuns,
      onEvent: (event: CompareEvent) => report(event),
    });

    const counterexample = result.counterexample;
    post({
      type: "verdict",
      ok: result.ok,
      runs: result.runs,
      seed: result.seed,
      shrinks: result.shrinks ?? 0,
      counterexample,
      // Both sides' full answers for the minimal input, so the page can show
      // the outputs that agree beside the one that does not.
      dead: counterexample ? normaliseAnswers(outputs, dead.ask(counterexample)) : undefined,
      rewrite: counterexample && result.threw === undefined ? normaliseAnswers(outputs, naive(counterexample)) : undefined,
      diffs: result.diffs,
      threw: result.threw,
    });
  } catch (err) {
    post({ type: "failure", message: err instanceof Error ? err.message : String(err) });
  }
}

function report(event: CompareEvent): void {
  switch (event.phase) {
    case "run":
      if (shouldReport(event.runs)) post({ type: "asking", runs: event.runs, inputs: event.inputs });
      return;
    case "diverged":
      post({ type: "diverged", runs: event.runs, inputs: event.inputs, diffs: event.diffs });
      return;
    case "shrink":
      post({ type: "shrink", shrinks: event.shrinks, inputs: event.inputs, diffs: event.diffs });
      return;
  }
}
