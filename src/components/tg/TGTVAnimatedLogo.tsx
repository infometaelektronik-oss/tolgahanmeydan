import { getTGTVChannelAnimation, getTGTVLogo } from "@/lib/tg-tv.functions";

type Props = {
  channelId?: string | null;
  src?: string;
  alt: string;
  className?: string;
  "data-testid"?: string;
};

export function TGTVAnimatedLogo({
  channelId,
  src,
  alt,
  className = "",
  "data-testid": testId,
}: Props) {
  const logoSrc = src || getTGTVLogo(channelId);
  const animClass = getTGTVChannelAnimation(channelId);
  const hasExplicitPosition = /\b(?:absolute|fixed|sticky)\b/.test(className);

  return (
    <div
      data-testid={testId}
      className={`tgtv-anim-shell ${hasExplicitPosition ? "" : "relative"} inline-flex w-fit shrink-0 select-none items-center justify-center ${animClass} ${className}`}
    >
      <img
        src={logoSrc}
        alt={alt}
        draggable={false}
        className="pointer-events-none h-full w-full object-contain"
      />
    </div>
  );
}
