import PVCJSLiveEngine from "../components/PVCJSLiveEngine";

export default function DemoPage() {
  return (
    <main className="min-h-screen bg-gray-950 text-white">
      <div className="mx-auto max-w-[1600px] px-6 py-8">
        <PVCJSLiveEngine />
      </div>
    </main>
  );
}
