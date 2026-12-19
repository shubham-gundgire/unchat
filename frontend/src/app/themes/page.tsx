import { redirect } from "next/navigation";

// Themes are built in and chosen in the chat composer; there is no theme editor.
export default function ThemesPage() {
  redirect("/chat");
}
