// Threadline brand marks, lockups and thread motif.
// Geometry and outlined wordmark come from brand/src/logo.mjs and brand/src/wordmark.json
// (duplicated here so the app builds without brand/, which is excluded from Docker builds).

const LINE_PATH = "M9 9H39";
const THREAD_PATH = "M24 9V24A12 12 0 0 0 36 36";
const WORDMARK_PATH =
  "M21.97 -607.42V-727.54H608.89V-607.42H385.74V0H246.09V-607.42ZM792.38 -289.06V0H658.59V-727.54H792.38V-382.81H765.53Q790.43 -451.66 835.6 -489.01Q880.76 -526.37 949.61 -526.37Q1004.3 -526.37 1045.31 -502.69Q1086.33 -479 1109.28 -433.59Q1132.23 -388.18 1132.23 -322.75V0H998.44V-299.32Q998.44 -354 972.56 -382.08Q946.68 -410.16 899.32 -410.16Q868.07 -410.16 843.9 -397.46Q819.73 -384.77 806.05 -357.91Q792.38 -331.05 792.38 -289.06ZM1212.7 0V-515.62H1341.6V-428.71H1343.07Q1357.23 -474.61 1387.5 -497.31Q1417.77 -520.02 1468.55 -520.02Q1480.76 -520.02 1491.26 -519.53Q1501.76 -519.04 1509.57 -518.07V-402.34Q1502.25 -403.32 1485.16 -404.54Q1468.07 -405.76 1449.51 -405.76Q1420.21 -405.76 1396.78 -392.33Q1373.34 -378.91 1359.91 -352.29Q1346.48 -325.68 1346.48 -285.64V0ZM1778.03 11.72Q1700.39 11.72 1643.02 -22.95Q1585.64 -57.62 1554.39 -118.41Q1523.14 -179.2 1523.14 -257.32Q1523.14 -335.94 1555.13 -396.97Q1587.11 -458.01 1643.51 -492.68Q1699.9 -527.34 1773.14 -527.34Q1829.3 -527.34 1875.44 -507.81Q1921.58 -488.28 1954.79 -452.64Q1987.99 -416.99 2005.81 -367.92Q2023.63 -318.85 2023.63 -259.77V-223.63H1573.44V-312.01H1958.2L1898.14 -289.55Q1898.14 -331.05 1883.25 -361.08Q1868.36 -391.11 1840.77 -407.47Q1813.18 -423.83 1775.59 -423.83Q1738.48 -423.83 1711.13 -407.47Q1683.79 -391.11 1668.65 -361.08Q1653.52 -331.05 1653.52 -289.55V-231.45Q1653.52 -189.45 1668.65 -157.71Q1683.79 -125.98 1712.35 -108.4Q1740.92 -90.82 1781.45 -90.82Q1811.23 -90.82 1834.18 -99.61Q1857.13 -108.4 1872.51 -124.02Q1887.89 -139.65 1894.24 -160.64H2017.77Q2008.5 -109.86 1974.8 -71.04Q1941.11 -32.23 1890.33 -10.25Q1839.55 11.72 1778.03 11.72ZM2243.75 8.3Q2191.99 8.3 2151.95 -8.79Q2111.91 -25.88 2088.72 -60.3Q2065.53 -94.73 2065.53 -146Q2065.53 -189.94 2081.88 -218.75Q2098.24 -247.56 2126.56 -264.89Q2154.88 -282.23 2191.26 -291.26Q2227.64 -300.29 2267.68 -304.2Q2315.53 -309.57 2343.36 -313.72Q2371.19 -317.87 2383.4 -326.17Q2395.61 -334.47 2395.61 -351.56V-354.98Q2395.61 -375.49 2384.86 -391.36Q2374.12 -407.23 2354.1 -416.02Q2334.08 -424.8 2306.25 -424.8Q2277.93 -424.8 2256.69 -415.77Q2235.45 -406.74 2222.75 -390.87Q2210.06 -375 2208.11 -354H2081.15Q2084.57 -406.25 2112.65 -444.82Q2140.72 -483.4 2190.77 -504.88Q2240.82 -526.37 2309.67 -526.37Q2361.43 -526.37 2401.95 -514.16Q2442.48 -501.95 2470.56 -479Q2498.63 -456.05 2513.04 -423.58Q2527.44 -391.11 2527.44 -350.59V0H2396.58V-72.75H2394.63Q2381.93 -48.83 2362.16 -30.52Q2342.38 -12.21 2313.33 -1.95Q2284.28 8.3 2243.75 8.3ZM2278.91 -86.91Q2316.02 -86.91 2342.38 -100.59Q2368.75 -114.26 2382.42 -137.45Q2396.09 -160.64 2396.09 -189.45V-243.65Q2390.23 -239.75 2379.49 -236.57Q2368.75 -233.4 2354.35 -230.47Q2339.94 -227.54 2322.85 -224.61Q2305.76 -221.68 2287.7 -219.24Q2262.3 -215.33 2241.06 -207.03Q2219.82 -198.73 2207.37 -184.57Q2194.92 -170.41 2194.92 -148.44Q2194.92 -129.39 2205.18 -115.48Q2215.43 -101.56 2234.23 -94.24Q2253.03 -86.91 2278.91 -86.91ZM2807.62 10.74Q2740.72 10.74 2690.43 -22.95Q2640.14 -56.64 2612.3 -117.19Q2584.47 -177.73 2584.47 -258.3Q2584.47 -337.4 2612.55 -397.95Q2640.62 -458.5 2690.92 -492.43Q2741.21 -526.37 2807.13 -526.37Q2840.82 -526.37 2869.38 -517.33Q2897.95 -508.3 2920.9 -489.99Q2943.85 -471.68 2960.45 -443.36H2960.94V-727.54H3094.73V0H2962.89V-79.1H2962.4Q2946.78 -48.83 2923.58 -29.05Q2900.39 -9.28 2871.09 0.73Q2841.8 10.74 2807.62 10.74ZM2840.82 -99.61Q2879.39 -99.61 2907.96 -119.14Q2936.52 -138.67 2952.15 -174.56Q2967.77 -210.45 2967.77 -258.3Q2967.77 -306.64 2952.15 -342.04Q2936.52 -377.44 2907.96 -397.22Q2879.39 -416.99 2840.82 -416.99Q2804.69 -416.99 2777.34 -398.44Q2750 -379.88 2734.86 -344.48Q2719.73 -309.08 2719.73 -258.3Q2719.73 -207.52 2734.86 -172.12Q2750 -136.72 2777.34 -118.16Q2804.69 -99.61 2840.82 -99.61ZM3308.98 -727.54V0H3175.2V-727.54ZM3389.45 0V-515.62H3523.24V0ZM3455.86 -586.43Q3422.17 -586.43 3400.2 -607.42Q3378.22 -628.42 3378.22 -659.67Q3378.22 -691.41 3400.2 -712.16Q3422.17 -732.91 3455.86 -732.91Q3489.55 -732.91 3511.77 -712.16Q3533.98 -691.41 3533.98 -659.67Q3533.98 -628.42 3511.77 -607.42Q3489.55 -586.43 3455.86 -586.43ZM3737.5 -289.06V0H3603.71V-515.62H3735.06V-382.81H3710.64Q3735.55 -451.66 3780.71 -489.01Q3825.88 -526.37 3894.73 -526.37Q3949.41 -526.37 3990.43 -502.69Q4031.45 -479 4054.39 -433.59Q4077.34 -388.18 4077.34 -322.75V0H3943.55V-299.32Q3943.55 -354 3917.68 -382.08Q3891.8 -410.16 3844.43 -410.16Q3813.18 -410.16 3789.01 -397.46Q3764.84 -384.77 3751.17 -357.91Q3737.5 -331.05 3737.5 -289.06ZM4389.26 11.72Q4311.62 11.72 4254.25 -22.95Q4196.88 -57.62 4165.62 -118.41Q4134.38 -179.2 4134.38 -257.32Q4134.38 -335.94 4166.36 -396.97Q4198.34 -458.01 4254.74 -492.68Q4311.13 -527.34 4384.38 -527.34Q4440.53 -527.34 4486.67 -507.81Q4532.81 -488.28 4566.02 -452.64Q4599.22 -416.99 4617.04 -367.92Q4634.86 -318.85 4634.86 -259.77V-223.63H4184.67V-312.01H4569.43L4509.38 -289.55Q4509.38 -331.05 4494.48 -361.08Q4479.59 -391.11 4452 -407.47Q4424.41 -423.83 4386.82 -423.83Q4349.71 -423.83 4322.36 -407.47Q4295.02 -391.11 4279.88 -361.08Q4264.75 -331.05 4264.75 -289.55V-231.45Q4264.75 -189.45 4279.88 -157.71Q4295.02 -125.98 4323.58 -108.4Q4352.15 -90.82 4392.68 -90.82Q4422.46 -90.82 4445.41 -99.61Q4468.36 -108.4 4483.74 -124.02Q4499.12 -139.65 4505.47 -160.64H4629Q4619.73 -109.86 4586.04 -71.04Q4552.34 -32.23 4501.56 -10.25Q4450.78 11.72 4389.26 11.72Z";

/** Bare single-colour mark on its 48-unit grid, inheriting currentColor. */
export function ThreadlineMark({ size = 20, className }: { size?: number; className?: string }) {
  return (
    <svg
      viewBox="0 0 48 48"
      width={size}
      height={size}
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <path d={LINE_PATH} stroke="currentColor" strokeWidth={6} strokeLinecap="round" />
      <path d={THREAD_PATH} stroke="currentColor" strokeWidth={6} strokeLinecap="round" />
      <circle cx={36} cy={36} r={6} fill="currentColor" />
    </svg>
  );
}

/**
 * The Threadline app icon: a brand-blue tile with a white line and thread and a light-blue knot.
 * Below 48 px, enlarges the mark by 1.125× (matching favicon.svg) to stay crisp at small sizes.
 */
export function ThreadlineIcon({ size = 22, className }: { size?: number; className?: string }) {
  const transform = size < 48 ? "translate(5 5) scale(1.125)" : "translate(8 8)";
  return (
    <svg
      viewBox="0 0 64 64"
      width={size}
      height={size}
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <rect width={64} height={64} rx={14} fill="var(--brand-mark)" />
      <g transform={transform}>
        <path d={LINE_PATH} stroke="#FFFFFF" strokeWidth={6} strokeLinecap="round" />
        <path d={THREAD_PATH} stroke="#FFFFFF" strokeWidth={6} strokeLinecap="round" />
        <circle cx={36} cy={36} r={6} fill="var(--brand-knot)" />
      </g>
    </svg>
  );
}

/**
 * Full horizontal logo lockup (mark + outlined Inter Display wordmark).
 * Adapts to light and dark themes via --brand-line and --brand-wordmark.
 */
export function ThreadlineLogo({ height = 26, className }: { height?: number; className?: string }) {
  const width = Math.round(((231 / 36) * height) * 10) / 10;
  return (
    <span className={className ? `brand-logo ${className}` : "brand-logo"}>
      <svg
        viewBox="0 0 231 36"
        width={width}
        height={height}
        fill="none"
        aria-hidden="true"
      >
        <g transform="translate(-6 -6)">
          <path d={LINE_PATH} stroke="var(--brand-line)" strokeWidth={6} strokeLinecap="round" />
          <path d={THREAD_PATH} stroke="var(--brand-line)" strokeWidth={6} strokeLinecap="round" />
          <circle cx={36} cy={36} r={6} fill="var(--brand-line)" />
        </g>
        <path
          transform="translate(47.13 32.4) scale(0.039585)"
          d={WORDMARK_PATH}
          fill="var(--brand-wordmark)"
        />
      </svg>
      <span className="sr-only">Threadline</span>
    </span>
  );
}

/**
 * Sign-in thread motif: straight runs, quarter-circle turns, round caps, solid knots for settled
 * threads and a dotted run with an open knot for planned work.
 */
export function ThreadlineStoryMotif({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 280 96"
      width={280}
      height={96}
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <g stroke="var(--accent)" strokeWidth={4} strokeLinecap="round">
        <path d="M6 14H172" />
        <path d="M42 14V36A14 14 0 0 0 56 50H154" />
        <path d="M42 36V68A14 14 0 0 0 56 82H112" />
        <path d="M188 14H240" strokeDasharray="0.1 11" strokeOpacity={0.42} />
      </g>
      <circle cx={158} cy={50} r={6} fill="var(--accent)" />
      <circle cx={116} cy={82} r={6} fill="var(--accent)" />
      <circle cx={254} cy={14} r={6} stroke="var(--accent)" strokeWidth={3.5} strokeOpacity={0.42} />
    </svg>
  );
}
