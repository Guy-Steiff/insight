import InstantDiagnosticUpload from "./components/InstantDiagnosticUpload";

export default function HomePage() {
  return (
    <main className="min-h-screen bg-gray-950 text-white">
      <div className="mx-auto max-w-[1600px] px-6 py-8">
        <header className="mb-8">
          <p className="text-sm font-medium uppercase tracking-[0.25em] text-indigo-400">
            Insight Engine
          </p>
          <h1 className="mt-2 text-3xl font-bold md:text-4xl">
            Reveal hidden structure in validation data
          </h1>
          <p className="mt-2 max-w-3xl text-gray-400">
            Upload a CSV or XLSX dataset to inspect distributions, hierarchical
            groupings, correlations, and conditional relationships locally in
            your browser.
          </p>
        </header>

        <InstantDiagnosticUpload showDonations={process.env.NODE_ENV === "production"} />
        <footer className="mt-8 text-sm text-gray-500">
          <a href="/license/" className="hover:text-gray-300">MIT License</a>
        </footer>
      </div>
    </main>
  );
}
