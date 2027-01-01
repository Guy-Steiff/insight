export default function DonationLinks() {
  return (
    <div className="ml-auto flex max-w-full flex-wrap items-center justify-end gap-3">
      <a
        href="https://buymeacoffee.com/steiff"
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-2 text-sm font-medium text-gray-300 hover:text-white"
      >
        <img src="/buy-me-a-coffee.svg" alt="" width={24} height={24} />
        <span>Buy the developer a coffee</span>
      </a>
      <a href="bitcoin:bc1qqz6dxwc38lrhmp6u9880alkvretwv2d6ds5had" className="inline-flex min-w-0 max-w-full items-center gap-2">
        <span className="sr-only">Donate Bitcoin: </span>
        <img src="/bitcoin.svg" alt="" width={20} height={20} />
        <code className="break-all rounded bg-gray-200 px-1.5 py-1 text-xs text-gray-950">
          bc1qqz6dxwc38lrhmp6u9880alkvretwv2d6ds5had
        </code>
      </a>
    </div>
  );
}
