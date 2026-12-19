/**
 * The starters on the empty chat screen. Each is data: what the card says and
 * what it sends. Adding, removing or reordering one is a change to this list.
 *
 * mode "send" starts the chat at once; mode "fill" puts the text in the
 * message box so the person can finish it (it needs something of theirs: a
 * file, a topic).
 */
export interface Starter {
  id: string;
  title: string;
  hint: string;
  prompt: string;
  mode: "send" | "fill";
}
