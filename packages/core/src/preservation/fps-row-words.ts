/* ==================================================================== *
 * The frame-rate table's rows in words. The table (fps-patch-table.ts) is
 * generated from FW-V1's fps_patch.py, and its row labels use the
 * reconstruction's record and link names: "row 14, the steady self-loop (row
 * link ee: next = alt = 14), 68-byte r2016 record". That label stays on
 * `FpsRow.detail`, for developers and the JSON. Everything a person reads
 * names the row from this map instead (TESTING.md 42.88).
 *
 * Every entry patches the same thing: the one row of the build's frame program
 * that the camera repeats while it streams (the steady self-loop, whose next
 * and alternate links point at itself). Each is named "the steady frame row
 * (row N)", N being that row's index in the build's own table, as its label
 * gives it (a row, record, block or command page). The three 4.8.1.x labels
 * (4.8.1.7, 4.8.1.9, 4.8.1.20) give no index; their header 04 0d 0d 00 does
 * (next = alt = 0x0d), and their edits name block 13.
 *
 * The Nano 300's entry is not a row edit: it changes the camera's USB stream code (stage 1 and the late arm), so
 * it is named by the part it changes (CODE_PART), not by a row.
 * ==================================================================== */

/** The part of the image an entry that edits code, not a frame row, changes, by table id. A test pins it. */
const CODE_PART: Readonly<Record<string, string>> = {
  'nano_300-44.27.3.10-to27-latearm': 'the USB stream code',
};

/** The code part a table id changes, or null for an entry that edits a frame row. */
export function fpsCodePart(id: string): string | null {
  return CODE_PART[id] ?? null;
}

/** The steady row's index in each entry's frame table, by table id. A test pins one per entry. */
const STEADY_ROW_INDEX: Readonly<Record<string, number>> = {
  'compact_pro-1.0.3.0': 14,
  'compact_pro-1.0.3.2': 20,
  'compact_pro-4.9.1.15': 20,
  'compact_pro-4.9.2.0': 20,
  'compact_32k-1.3.0.8-to32': 13,
  'compact_32k-4.8.1.7-to32': 13,
  'compact_32k-4.8.1.9-to32': 13,
  'compact_32k-4.8.1.20-to32': 13,
  'compact_32k-1.3.0.0-to32': 8,
  'compact_32k-0.7.0.8-to32': 4,
  'compact_32k-0.8.0.0-to32': 6,
  'compact_32k-0.9.0.2-to32': 7,
  'compact_32k-0.9.0.6-to32': 7,
  'compact_32k-0.9.0.7-to32': 7,
  'compact_32k-0.9.1.0-to32': 7,
  'compact_32k-0.10.0.0-to32': 7,
  'compact_32k-1.0.0.0-to32': 7,
  'compact_32k-1.2.0.0-to32': 8,
  'compact_32k-1.3.0.8-FF-to32': 13,
  'compact_32k-4.16.1.7-FF-to32': 13,
  'compact_32k-4.8.2.1-to32': 13,
};

/** The steady row's index for a table id, or null for an id this map does not hold. */
export function fpsSteadyRowIndex(id: string): number | null {
  return STEADY_ROW_INDEX[id] ?? null;
}

/** The row a patch changes, in words: "the steady frame row (row 14)", or the code part it changes. */
export function fpsRowName(id: string): string {
  const part = fpsCodePart(id);
  if (part !== null) return part;
  const index = fpsSteadyRowIndex(id);
  return index === null ? 'the steady frame row' : `the steady frame row (row ${String(index)})`;
}
