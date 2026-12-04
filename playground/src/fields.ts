/**
 * The capsule's declared inputs, turned into something a person can type into.
 *
 * A capsule declares its inputs for machines: a cell address, a type, bounds
 * used to generate test cases. The same declarations describe a form exactly,
 * so the playground derives the form from the capsule rather than hard-coding
 * the pumpkin spreadsheet's five fields (Requirement 1.1). Point it at another
 * capsule and the form changes with it.
 *
 * Nothing here touches the DOM, so it can be tested in Node.
 */
import type { CapsuleInput, CellInput } from "../../src/core/capsule.js";
import { isoToSerial, serialToIso } from "../../src/core/oracle.js";

/** How a field is rendered. Maps onto one HTML control each. */
export type Control = "number" | "text" | "select" | "date" | "checkbox";

export interface FormField {
  name: string;
  label: string;
  description?: string;
  control: Control;
  /** The dead system accepted an empty cell here, so blank is a real choice. */
  allowBlank: boolean;
  /** `min`, `max` and `step` as HTML attribute values, when the capsule bounds the input. */
  min?: string;
  max?: string;
  step?: string;
  /** For a select: the values the dead system accepted. */
  options?: string[];
}

/**
 * What the capsule calls a cell is written for code. Give it to a person instead.
 *
 * Sentence case, not title case: "Unit price" reads as a label, "Unit Price"
 * reads as a heading. An all-capitals run is treated as an acronym and left
 * alone, so "VATRate" becomes "VAT rate" rather than "Vatrate".
 */
export function humanLabel(name: string): string {
  const words = name
    .replace(/[_-]+/g, " ")
    // Split camelCase, and split an acronym from the word that follows it.
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .trim()
    .split(/\s+/);
  return words
    .map((word, i) => {
      if (word.length > 1 && word === word.toUpperCase()) return word;
      const lower = word.toLowerCase();
      return i === 0 ? lower.charAt(0).toUpperCase() + lower.slice(1) : lower;
    })
    .join(" ");
}

/**
 * What to call an input where there is no room for a hint beside it.
 *
 * The capsule's own description is the best words anyone wrote for the field,
 * so it is preferred, cut at the first semicolon or full stop: "Customer tier;
 * blank for walk-in customers" is a label plus a note, and only the label is a
 * label. With no description, the code name is spaced out instead — never shown
 * as `orderDate`, and never upper-cased into `ORDERDATE`.
 */
export function inputLabel(input: Pick<CapsuleInput, "name" | "description">): string {
  const described = input.description?.split(/[;.]/)[0]?.trim();
  if (!described) return humanLabel(input.name);
  return described.charAt(0).toUpperCase() + described.slice(1);
}

/** Describe the control for one declared input. */
export function toFormField(input: CapsuleInput): FormField {
  const base = {
    name: input.name,
    label: humanLabel(input.name),
    description: input.description,
    allowBlank: input.allowBlank ?? false,
  };
  const bounds = { min: numberAttr(input.min), max: numberAttr(input.max) };
  switch (input.type) {
    case "integer":
      return { ...base, ...bounds, control: "number", step: "1" };
    case "number":
      // decimals is the capsule's money precision: 2 decimals means steps of 0.01.
      return { ...base, ...bounds, control: "number", step: input.decimals === undefined ? "any" : String(10 ** -input.decimals) };
    case "date":
      return { ...base, control: "date", min: input.minDate, max: input.maxDate };
    case "boolean":
      return { ...base, control: "checkbox" };
    case "text":
      return input.options?.length ? { ...base, control: "select", options: input.options } : { ...base, control: "text" };
  }
}

/**
 * A control's string value, turned back into the value the cell holds.
 *
 * An empty control means a blank cell, not a zero: the dead system treated the
 * two differently, so the distinction has to survive the form.
 */
export function coerceFieldValue(input: CapsuleInput, raw: string): CellInput {
  if (input.type === "boolean") return raw === "true" || raw === "on";
  if (raw === "") return null;
  if (input.type === "number" || input.type === "integer") {
    const n = Number(raw);
    return Number.isFinite(n) ? n : null;
  }
  return raw;
}

/**
 * A cell's value, turned into what the control should show.
 *
 * Dates arrive as Excel serial numbers (the workbook's own saved inputs do),
 * and `<input type="date">` wants an ISO date, so they are converted here.
 */
export function toFieldValue(input: CapsuleInput, value: CellInput): string {
  if (value === null || value === undefined) return "";
  if (input.type === "boolean") return value === true || value === "TRUE" ? "true" : "false";
  if (input.type === "date") return typeof value === "number" ? serialToIso(value) : String(value);
  return String(value);
}

/** The ISO date the oracle will read for a date field, for round-trip checks. */
export function fieldValueToSerial(iso: string): number {
  return isoToSerial(iso);
}

function numberAttr(v: number | undefined): string | undefined {
  return v === undefined ? undefined : String(v);
}
