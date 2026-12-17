import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { count, move, reduced } from "./motion";
import { dataCurta, dinheiro } from "./rascunho";

/**
 * The fjord frame: the projected balance drawn over the water. The curve
 * morphs between projections, draws itself the first time a balance exists,
 * and the first negative day pulses. Drag or use the arrows to read a day.
 */
export function Lake({
  saldos,
  low,
  etapa,
  ativo,
  hoje,
}: {
  saldos: number[];
  low: number | null;
  etapa: number;
  /** A balance exists: the first one draws the curve in. */
  ativo: boolean;
  hoje: string;
}) {
  const n = saldos.length - 1;
  const svg = useRef<SVGSVGElement>(null);
  const amount = useRef<HTMLElement>(null);
  const prev = useRef<number[]>([]);
  const revealed = useRef(false);
  const prevLow = useRef<number | null>(null);
  const frame = useRef(0);
  /** Scenes mounted: the step's and the next one; the ones seen stay, to fade back. */
  const cenas = useRef(0);
  cenas.current = Math.max(cenas.current, etapa + 3);
  const [cursor, setCursor] = useState<number | null>(null);
  const padrao = etapa === 0 ? 0 : n;
  const atual = cursor ?? padrao;

  const x = (i: number) => 10 + (i * 580) / n;
  const min = Math.min(...saldos, 0);
  const max = Math.max(...saldos, 0);
  const y = (v: number) => 18 + ((max - v) * 131) / (max - min || 1);

  function dot(i: number, yy: number, r: number, c: string) {
    const el = svg.current;
    const w = Math.max(1, el?.clientWidth ?? 1);
    const h = Math.max(1, el?.clientHeight ?? 1);
    return `<ellipse cx="${x(i)}" cy="${yy}" rx="${(r * 600) / w}" ry="${(r * 170) / h}" fill="${c}"/>`;
  }

  function paint(animar: boolean) {
    const el = svg.current;
    if (!el) return;
    const line = el.querySelector(".line") as SVGPathElement;
    const area = el.querySelector(".area") as SVGPathElement;
    const points = [0];
    for (let i = 1; i <= n; i++)
      if (saldos[i] !== saldos[i - 1] || i === n) points.push(i);
    const fresh = animar && ativo && !revealed.current;
    if (fresh) {
      revealed.current = true;
      line.setAttribute("pathLength", "1");
      move(
        line,
        [
          { strokeDasharray: "1", strokeDashoffset: 1 },
          { strokeDasharray: "1", strokeDashoffset: 0 },
        ],
        650,
      );
    }
    if (animar && ativo && !area.getAnimations().length)
      move(area, [{ opacity: 0.2 }, { opacity: 1 }], 240);
    const pulse =
      animar &&
      low !== null &&
      (prevLow.current !== low || fresh || etapa === 2);
    prevLow.current = low;
    const target = saldos.map(y);
    const last = prev.current;
    const from =
      !animar || !last.length
        ? target
        : target.map(
            (_, i) => last[Math.round((i * (last.length - 1)) / n)] ?? 0,
          );
    const start = performance.now();
    cancelAnimationFrame(frame.current);
    function step(now: number) {
      if (!el) return;
      const t =
        reduced() || !animar
          ? 1
          : 1 - (1 - Math.min(1, (now - start) / 240)) ** 4;
      const ys = target.map(
        (v, i) => (from[i] ?? v) + (v - (from[i] ?? v)) * t,
      );
      prev.current = ys;
      let d = `M10 ${ys[0]}`;
      for (let b = 1; b <= n; b++) {
        const a = b - 1;
        const mid = x(a) + (x(b) - x(a)) * 0.55;
        d += ` C${mid} ${ys[a]} ${mid} ${ys[b]} ${x(b)} ${ys[b]}`;
      }
      line.setAttribute("d", d);
      area.setAttribute("d", `${d}L590 170H10Z`);
      el.querySelector(".zero")?.setAttribute("d", `M10 ${y(0)}H590`);
      const dots = el.querySelector(".dots") as SVGGElement;
      dots.innerHTML = `${points
        .map((i) =>
          dot(
            i,
            ys[i] ?? 0,
            i === low ? 7 : 3.5,
            i === low ? "#ff803e" : "currentColor",
          ),
        )
        .join("")}<g class="cursor"></g>`;
      if (t < 1) frame.current = requestAnimationFrame(step);
      else if (pulse) {
        const sun = dots.querySelector('ellipse[fill="#ff803e"]') as SVGElement;
        if (sun) {
          sun.style.cssText = "transform-box:fill-box;transform-origin:center";
          move(
            sun,
            [
              { transform: "scale(1)" },
              { transform: "scale(1.65)" },
              { transform: "scale(1)" },
            ],
            650,
          );
        }
      }
    }
    step(start);
  }

  // biome-ignore lint/correctness/useExhaustiveDependencies: repaints on new data only
  useLayoutEffect(() => {
    setCursor(null);
    paint(true);
  }, [saldos, low, etapa, ativo]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: dots keep their size
  useEffect(() => {
    const again = () => paint(false);
    addEventListener("resize", again);
    return () => removeEventListener("resize", again);
  }, [saldos, low]);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  const valor = saldos[atual] ?? 0;
  useLayoutEffect(() => {
    const el = amount.current;
    if (!el) return;
    if (cursor === null) count(el, valor, dinheiro);
    else {
      cancelAnimationFrame((el as { tick?: number }).tick ?? 0);
      (el as { last?: number }).last = valor;
      el.textContent = dinheiro(valor);
    }
  }, [valor, cursor]);

  useLayoutEffect(() => {
    const el = svg.current;
    const g = el?.querySelector(".cursor");
    if (!el || !g) return;
    if (cursor === null) {
      g.innerHTML = "";
      return;
    }
    const line = el.querySelector(".line") as SVGPathElement;
    let a = 0;
    let b = line.getTotalLength();
    for (let j = 0; j < 14; j++) {
      const m = (a + b) / 2;
      if (line.getPointAtLength(m).x < x(cursor)) a = m;
      else b = m;
    }
    g.innerHTML = `<path d="M${x(cursor)} 0V170" stroke="currentColor" opacity=".6"/>${dot(cursor, line.getPointAtLength(b).y, 5, "#ff986e")}`;
  });

  const data = (i: number) => dataCurta(hoje, i);
  const stamp = `${
    etapa === 1 || etapa === 2 ? "Estimativa · " : ""
  }${atual === 0 ? "Saldo inicial" : atual === n ? "Saldo previsto" : "Saldo"} em ${data(atual)}`;
  const scrub = (i: number) => setCursor(Math.min(n, Math.max(0, i)));

  return (
    <div id="frame">
      <div id="fjord">
        {[1, 2, 3, 4].slice(0, cenas.current).map((i) => (
          <img
            key={i}
            src={`/onboarding/fiorde-etapa-${i}.webp`}
            alt={i === 1 ? "Veleiro no fiorde sob o sol laranja" : ""}
          />
        ))}
      </div>
      <div id="sea">
        <div className="row">
          <div id="read">
            <small id="stamp">{stamp}</small>
            <strong id="amount" ref={amount} />
          </div>
          <div id="annotation">
            {low !== null ? (
              <>
                Primeiro negativo
                <br />
                {data(low)} · {dinheiro(saldos[low] ?? 0)}
              </>
            ) : etapa === 0 ? (
              "Hoje"
            ) : (
              `${n} dias`
            )}
          </div>
        </div>
        <div id="plot">
          <svg
            ref={svg}
            id="lake"
            tabIndex={0}
            // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: the curve itself is the day slider
            role="slider"
            aria-label="Saldo por dia"
            aria-valuemin={0}
            aria-valuemax={n}
            aria-valuenow={atual}
            aria-valuetext={`${data(atual)} · ${dinheiro(valor)}`}
            className="curve"
            viewBox="0 0 600 170"
            preserveAspectRatio="none"
            onPointerDown={(e) => {
              const box = e.currentTarget.getBoundingClientRect();
              scrub(
                Math.round(
                  ((((e.clientX - box.left) / box.width) * 600 - 10) * n) / 580,
                ),
              );
            }}
            onPointerMove={(e) => {
              const box = e.currentTarget.getBoundingClientRect();
              scrub(
                Math.round(
                  ((((e.clientX - box.left) / box.width) * 600 - 10) * n) / 580,
                ),
              );
            }}
            onPointerLeave={() => setCursor(null)}
            onBlur={() => setCursor(null)}
            onKeyDown={(e) => {
              if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
              e.preventDefault();
              scrub(atual + (e.key === "ArrowLeft" ? -1 : 1));
            }}
          >
            <defs>
              <linearGradient id="gradlake" x2="0" y2="1">
                <stop stopColor="#c3e6f5" stopOpacity=".42" />
                <stop offset="1" stopColor="#55819e" stopOpacity=".02" />
              </linearGradient>
            </defs>
            <path className="zero" stroke="#e8885c" strokeDasharray="5 6" />
            <path className="area" fill="url(#gradlake)" />
            <path
              className="line"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.6"
              vectorEffect="non-scaling-stroke"
            />
            <g className="dots" />
          </svg>
        </div>
        <div className="row">
          <small>{data(0)}</small>
          <small id="mid">{data(n / 2)}</small>
          <small id="end">{data(n)}</small>
        </div>
      </div>
    </div>
  );
}
