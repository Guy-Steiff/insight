import { readFile } from "node:fs/promises";
import path from "node:path";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "MIT License | Insight Engine",
};

export default async function LicensePage() {
  const license = await readFile(path.join(process.cwd(), "LICENSE"), "utf8");

  return (
    <main className="min-h-screen bg-gray-950 px-6 py-8 text-white">
      <div className="mx-auto max-w-3xl">
        <a href="/" className="text-sm text-indigo-400 hover:text-indigo-300">
          &larr; Back to Insight
        </a>
        <h1 className="mt-6 text-3xl font-bold">MIT License</h1>
        <pre className="mt-6 whitespace-pre-wrap text-sm leading-relaxed text-gray-300">{license}</pre>
      </div>
    </main>
  );
}
