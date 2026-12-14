// What Save the corrections says (Type into the Blind Spot agreement), shared by the web form and the app.
// REQ-201 (7113): a typed charge (VLF, LDW, T&LDW, PAP/PEC, Waiver Saver, winter tires) goes to the booking; a charge the
// booking cannot take stays on the form only, with the reason.
export interface BoxesSaved { saved: number; written_back: string[]; charges_written_back?: Array<{ box: string }>; charges_kept_on_form?: Array<{ box: string; why: string }> }

export function boxesSavedText(r: BoxesSaved, label: (box: string) => string): { ok: boolean; text: string } {
  const back = [...r.written_back, ...(r.charges_written_back ?? []).map((c) => label(c.box))];
  const kept = (r.charges_kept_on_form ?? []).map((c) => `${label(c.box)}: ${c.why}`);
  return { ok: !kept.length, text: `Saved ${r.saved} box${r.saved === 1 ? '' : 'es'}${back.length ? `; also on the booking: ${back.join(', ')}` : ''}.${kept.length ? ` On the form only: ${kept.join('; ')}.` : ''} Open the preview to check it.` };
}
