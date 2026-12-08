import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Header } from "@/components/Header";
import { AuthProvider } from "@/lib/auth";
import "./globals.css";

export const metadata: Metadata = {
  title: "Shorty: fast, trackable short links",
  description: "Shorten links, pick custom aliases, and see who clicks.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <AuthProvider>
          <Header />
          <main className="mx-auto w-full max-w-5xl px-4 py-10">{children}</main>
        </AuthProvider>
      </body>
    </html>
  );
}
