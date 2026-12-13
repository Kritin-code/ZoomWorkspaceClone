import type { Metadata } from "next";
import Shell from "@/components/Shell";
import "./globals.css";
import "./workplace.css";
import "./calendar.css";
import "./room.css";

export const metadata: Metadata = {
  title: "Zoom Workplace · Educational clone",
  description: "An unofficial educational meeting application. Not affiliated with Zoom.",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body><Shell>{children}</Shell></body></html>;
}
