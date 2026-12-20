import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "NexaCRM — Customer relationships, clearly managed",
  description: "A responsive CRM workspace for customers, sales, tasks and business reporting."
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}