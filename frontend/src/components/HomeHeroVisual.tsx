import { motion, useScroll, useSpring, useTransform } from "framer-motion";
import { useRef, useState } from "react";

import {
  AdaFallbackCoinSvg,
  DjedCoinSvg,
  IusdCoinSvg,
  UsdmCoinSvg,
} from "./CoinSvgs";

export function HomeHeroVisual() {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [fallbackCoins, setFallbackCoins] = useState<Record<string, boolean>>({});

  const markFallback = (key: string) => {
    setFallbackCoins((prev) => (prev[key] ? prev : { ...prev, [key]: true }));
  };

  const { scrollYProgress } = useScroll({
    target: stageRef,
    offset: ["start end", "end start"],
  });

  // Spring-damped normalized scroll value for 120fps GPU compositor updates.
  const smoothScroll = useSpring(scrollYProgress, {
    stiffness: 110,
    damping: 26,
    mass: 0.35,
  });

  const djedParallaxY = useTransform(smoothScroll, [0, 1], [-14, 18]);
  const djedParallaxRot = useTransform(smoothScroll, [0, 1], [-4, 5]);

  const usdmParallaxY = useTransform(smoothScroll, [0, 1], [14, -16]);
  const usdmParallaxRot = useTransform(smoothScroll, [0, 1], [3.5, -4]);

  const adaParallaxY = useTransform(smoothScroll, [0, 1], [8, -10]);
  const adaParallaxRot = useTransform(smoothScroll, [0, 1], [1.5, -2]);

  const iusdParallaxY = useTransform(smoothScroll, [0, 1], [-18, 20]);
  const iusdParallaxRot = useTransform(smoothScroll, [0, 1], [-3, 4]);

  const baseUrl =
    (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? "/";

  return (
    <div ref={stageRef} className="og-hero-visual">
      <svg viewBox="0 0 560 420" className="og-hero-circuit-svg" aria-hidden="true">
        <defs>
          <radialGradient id="ogHeroForestGlow" cx="38%" cy="68%" r="58%">
            <stop offset="0%" stopColor="#7ad089" stopOpacity="0.30" />
            <stop offset="38%" stopColor="#31633a" stopOpacity="0.22" />
            <stop offset="76%" stopColor="#0a0b0a" stopOpacity="0" />
          </radialGradient>
        </defs>
        <circle cx="265" cy="235" r="205" fill="url(#ogHeroForestGlow)" />
        <path
          d="M 20,280 L 135,280 L 195,220 L 365,220 L 425,160 L 540,160"
          fill="none"
          stroke="#232724"
          strokeWidth="1.5"
        />
        <path
          d="M 20,280 L 135,280 L 195,220 L 365,220 L 425,160 L 540,160"
          fill="none"
          stroke="#68b777"
          strokeWidth="1.5"
          strokeOpacity="0.7"
          className="og-circuit-flow"
        />
        <path
          d="M 36,120 L 165,120 L 220,175 L 345,175 L 405,235 L 524,235"
          fill="none"
          stroke="#232724"
          strokeWidth="1.25"
        />
        <path
          d="M 36,120 L 165,120 L 220,175 L 345,175 L 405,235 L 524,235"
          fill="none"
          stroke="#68b777"
          strokeWidth="1.25"
          strokeOpacity="0.48"
          className="og-circuit-flow"
        />
        <circle cx="135" cy="280" r="3" fill="#68b777" />
        <circle cx="425" cy="160" r="3" fill="#68b777" />
        <circle cx="165" cy="120" r="2.5" fill="#9d8df1" />
      </svg>

      <div className="og-coins-stage" aria-hidden="true">
        {/* Top-Left: DJED Real 3D Metallic Token */}
        <motion.div
          className="og-coin-pos og-coin-djed-tl"
          style={{ y: djedParallaxY, rotate: djedParallaxRot, willChange: "transform" }}
        >
          <motion.div
            animate={{ y: [-6, 6, -6], rotate: [-1.2, 1.2, -1.2] }}
            transition={{ duration: 6.4, repeat: Infinity, ease: "easeInOut" }}
            style={{ willChange: "transform" }}
          >
            {fallbackCoins.djed ? (
              <DjedCoinSvg className="og-coin-img og-coin-sm" />
            ) : (
              <img
                src={`${baseUrl}coins/djed-coin.png`}
                alt=""
                draggable={false}
                loading="eager"
                decoding="async"
                onError={() => markFallback("djed")}
                className="og-coin-img og-coin-sm"
              />
            )}
          </motion.div>
        </motion.div>

        {/* Top-Right: USDM Real 3D Metallic Token */}
        <motion.div
          className="og-coin-pos og-coin-usdm-tr"
          style={{ y: usdmParallaxY, rotate: usdmParallaxRot, willChange: "transform" }}
        >
          <motion.div
            animate={{ y: [7, -7, 7], rotate: [1.4, -1.4, 1.4] }}
            transition={{ duration: 7.2, repeat: Infinity, ease: "easeInOut" }}
            style={{ willChange: "transform" }}
          >
            {fallbackCoins.usdm ? (
              <UsdmCoinSvg className="og-coin-img og-coin-sm" />
            ) : (
              <img
                src={`${baseUrl}coins/usdm-coin.png`}
                alt=""
                draggable={false}
                loading="eager"
                decoding="async"
                onError={() => markFallback("usdm")}
                className="og-coin-img og-coin-sm"
              />
            )}
          </motion.div>
        </motion.div>

        {/* Center Hero: Cardano ADA Real 3D Metallic Token */}
        <motion.div
          className="og-coin-pos og-coin-ada"
          style={{ y: adaParallaxY, rotate: adaParallaxRot, willChange: "transform" }}
        >
          <motion.div
            animate={{ y: [-7, 7, -7], rotate: [-1.1, 1.1, -1.1] }}
            transition={{ duration: 5.6, repeat: Infinity, ease: "easeInOut" }}
            style={{ willChange: "transform" }}
          >
            {fallbackCoins.ada ? (
              <AdaFallbackCoinSvg className="og-coin-img og-coin-hero" />
            ) : (
              <img
                src={`${baseUrl}coins/ada-coin.png`}
                alt=""
                draggable={false}
                loading="eager"
                decoding="async"
                onError={() => markFallback("ada")}
                className="og-coin-img og-coin-hero"
              />
            )}
          </motion.div>
        </motion.div>

        {/* Bottom-Right: iUSD Real 3D Metallic Token */}
        <motion.div
          className="og-coin-pos og-coin-iusd-br"
          style={{ y: iusdParallaxY, rotate: iusdParallaxRot, willChange: "transform" }}
        >
          <motion.div
            animate={{ y: [6, -6, 6], rotate: [-1.3, 1.3, -1.3] }}
            transition={{ duration: 6.8, repeat: Infinity, ease: "easeInOut" }}
            style={{ willChange: "transform" }}
          >
            {fallbackCoins.iusd ? (
              <IusdCoinSvg className="og-coin-img og-coin-xs" />
            ) : (
              <img
                src={`${baseUrl}coins/iusd-coin.png`}
                alt=""
                draggable={false}
                loading="eager"
                decoding="async"
                onError={() => markFallback("iusd")}
                className="og-coin-img og-coin-xs"
              />
            )}
          </motion.div>
        </motion.div>
      </div>
    </div>
  );
}
