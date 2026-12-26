/**
 * VS Code turns [text](address) in a message into a link, and such a link can run any of its commands. Names of chats, files
 * and notes can come from elsewhere, for example from a project that someone else made. A space without width in between
 * keeps them as they are.
 */
export function withoutLinks(text: string): string {
  return text.replaceAll("](", "]\u200b(");
}
