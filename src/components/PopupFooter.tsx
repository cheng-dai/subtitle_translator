// The last line of the popup, like the Settings footer. New installs get no
// update badge or note, so this is how everyone finds What's new, and the
// version shows that Lingon is looked after.
export default function PopupFooter({
  version,
  onOpenWhatsNew,
}: {
  version: string;
  onOpenWhatsNew: () => void;
}) {
  return (
    <footer className="mx-4 whitespace-nowrap border-t border-neutral-200 py-3 text-xs text-neutral-500">
      Lingon {version} ·{" "}
      <button type="button" onClick={onOpenWhatsNew} className="text-neutral-900 underline">
        What’s new
      </button>
    </footer>
  );
}
