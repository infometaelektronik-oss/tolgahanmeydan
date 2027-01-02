import { useEffect, useRef } from "react";

type Props = {
  onDone: () => void;
};

export function SplashScreen({ onDone }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    v.muted = false;
    v.volume = 1;
    v.play().catch((err) => {
      console.warn("Opening video autoplay blocked by browser:", err?.name || err);
    });
  }, []);

  return (
    <video
      ref={videoRef}
      src="/assets/aistudio/A__l___ekran__ve_m_zik_tasar_m__c7a6d26c_af8ad6fe.mp4"
      autoPlay
      playsInline
      preload="auto"
      onEnded={onDone}
      onError={onDone}
      className="fixed inset-0 z-[200] h-screen w-screen bg-black object-cover"
    />
  );
}
