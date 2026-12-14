export function BootScreen() {
  return (
    <div className="flex min-h-dvh items-center justify-center">
      <div className="flex flex-col items-center gap-3">
        <div className="bg-primary/15 text-primary flex size-10 items-center justify-center rounded-lg">
          <svg viewBox="0 0 32 32" className="size-5" aria-hidden>
            <path
              d="M6 21.5 L11.5 14 L16 18 L21 8.5 L26 20"
              fill="none"
              stroke="currentColor"
              strokeWidth="3"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </div>
        <p className="text-muted-foreground text-sm">Signal</p>
      </div>
    </div>
  );
}
