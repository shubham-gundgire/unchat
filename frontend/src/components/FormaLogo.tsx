export function FormaMark({
  className = "h-5 w-5",
  inverted = false,
}: {
  className?: string;
  inverted?: boolean;
}) {
  const fill = inverted ? "#FFFFFF" : "#111113";
  return (
    <svg
      viewBox="0 0 36 36"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <path d="M12 7.5H24L18.8 16.5H6.8L12 7.5Z" fill={fill} />
      <path
        d="M19.8 13.8H26.8L21.6 22.8H9.8L12.1 18.8H16.9L19.8 13.8Z"
        fill={inverted ? "#FFFFFF" : "#38BDF8"}
      />
      <path
        d="M22.4 20.1H29.2L24 29.1H12.8L15.1 25.1H19.5L22.4 20.1Z"
        fill={inverted ? "#FFFFFF" : "#34D399"}
      />
    </svg>
  );
}

export function FormaLogoBadge({
  size = "md",
  animated = true,
}: {
  size?: "xs" | "sm" | "md";
  animated?: boolean;
}) {
  const outerDims =
    size === "md"
      ? "h-[54px] w-[54px] rounded-[17px] p-[2px]"
      : size === "xs"
        ? "h-[27px] w-[27px] shrink-0 rounded-[9px] p-[1.5px]"
        : "h-9 w-9 rounded-[12px] p-[2px]";

  const innerDims =
    size === "md" ? "rounded-[15px] p-2" : size === "xs" ? "rounded-[7.5px] p-[3.5px]" : "rounded-[10px] p-1.5";

  return (
    <div
      className={`relative inline-flex items-center justify-center overflow-hidden shadow-[0_6px_18px_-8px_rgba(17,17,19,0.14)] ${outerDims}`}
      style={
        !animated
          ? {
              background:
                "linear-gradient(135deg, #38BDF8 0%, #818CF8 50%, #34D399 100%)",
            }
          : { backgroundColor: "#EBECEE" }
      }
    >
      {animated && (
        <div
          aria-hidden="true"
          className="animate-neon-border pointer-events-none absolute -inset-[100%]"
          style={{
            background:
              "conic-gradient(from 0deg, transparent 0deg, transparent 170deg, #FDE047 230deg, #4ADE80 280deg, #38BDF8 330deg, #F472B6 355deg, transparent 360deg)",
          }}
        />
      )}
      <div
        className={`relative z-10 flex h-full w-full items-center justify-center bg-white ${innerDims}`}
      >
        <FormaMark className="h-full w-full" />
      </div>
    </div>
  );
}
