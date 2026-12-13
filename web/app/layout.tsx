import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Track Car | Fleet Administration",
  description: "Private fleet administration, secure device enrollment links and vehicle status."
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="ar" dir="rtl"><body>{children}</body></html>;
}
