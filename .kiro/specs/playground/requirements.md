# Requirements: playground

## Introduction
A hosted page that judges can use in January with no login, no install, no API key and no LLM.

## Requirement 1: The dead system speaks
1.1 THE SYSTEM SHALL load the pumpkin capsule in the browser and show its inputs as a form and its outputs live.
1.2 WHEN an input changes THE SYSTEM SHALL show the dead system's answer within 100 ms.

## Requirement 2: Unit tests pass, the séance doesn't
2.1 THE SYSTEM SHALL show the naive rewrite passing its two hand-picked unit tests.
2.2 WHEN the user presses "Hold the séance" THE SYSTEM SHALL run differential testing in the browser with seed 42 and show the run count, the shrinking and the minimal counterexample, side by side.

## Requirement 3: Ruling cards
3.1 THE SYSTEM SHALL show each undecided quirk as a card in plain language: "Order of 1 pumpkin at 7.00 with 3 returned. Old system: credit −11. New: −10. Which is right?"
3.2 WHEN the user rules (keep the old behaviour, or the new one is right) THE SYSTEM SHALL show the resulting spec requirement in EARS form.

## Requirement 4: Look and feel
4.1 THE SYSTEM SHALL use a restrained Halloween look (dark paper, candlelight accent, a serif for the dead system's voice) that serves the "dead system testifies" metaphor and doesn't hide the data.
4.2 THE SYSTEM SHALL work with a keyboard, meet WCAG AA contrast and respect reduced motion.
