import React from 'react';
import type { DailySpendPoint, QuarterlyMonthPoint } from '../lib/analytics';

export interface DonutSlice {
  label: string;
  value: number;
  color: string;
}

interface SavingsDonutChartProps {
  slices: DonutSlice[];
  centerValue: string;
  centerLabel: string;
  size?: number;
}

export const SavingsDonutChart: React.FC<SavingsDonutChartProps> = ({
  slices,
  centerValue,
  centerLabel,
  size = 152,
}) => {
  const positive = slices.filter((s) => s.value > 0);
  const total = positive.reduce((sum, s) => sum + s.value, 0);
  const strokeWidth = 18;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const center = size / 2;

  let cumulativeOffset = 0;

  return (
    <div className="relative inline-flex items-center justify-center shrink-0">
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        role="img"
        aria-label={`${centerLabel}: ${centerValue}`}
        className="-rotate-90"
      >
        <circle
          cx={center}
          cy={center}
          r={radius}
          fill="none"
          stroke="rgba(245,239,243,0.08)"
          strokeWidth={strokeWidth}
        />
        {total > 0 &&
          positive.map((slice) => {
            const fraction = slice.value / total;
            const dashLength = Math.max(0, fraction * circumference);
            const dashGap = circumference - dashLength;
            const offset = -cumulativeOffset;
            cumulativeOffset += dashLength;
            return (
              <circle
                key={slice.label}
                cx={center}
                cy={center}
                r={radius}
                fill="none"
                stroke={slice.color}
                strokeWidth={strokeWidth}
                strokeDasharray={`${dashLength} ${dashGap}`}
                strokeDashoffset={offset}
                strokeLinecap="butt"
              />
            );
          })}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-4 pointer-events-none">
        <span className="text-base font-semibold text-[#F5EFF3] tabular-nums leading-tight">
          {centerValue}
        </span>
        <span className="text-[10px] uppercase tracking-wider text-[#A896A3] mt-0.5 leading-tight">
          {centerLabel}
        </span>
      </div>
    </div>
  );
};

interface CumulativeSpendChartProps {
  points: DailySpendPoint[];
  totalLimit: number;
  elapsedDays: number;
  isCurrentMonth: boolean;
  isFutureMonth: boolean;
  maskAmounts?: boolean;
  fmtMoney: (val: number) => string;
}

export const CumulativeSpendChart: React.FC<CumulativeSpendChartProps> = ({
  points,
  totalLimit,
  elapsedDays,
  isCurrentMonth,
  isFutureMonth,
  maskAmounts = false,
  fmtMoney,
}) => {
  if (points.length === 0) return null;

  const width = 640;
  const height = 160;
  const padLeft = 48;
  const padRight = 14;
  const padTop = 14;
  const padBottom = 24;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const activePoints = isFutureMonth ? [] : points.slice(0, Math.max(1, elapsedDays));
  const maxSpent = activePoints.length > 0 ? activePoints[activePoints.length - 1].cumulativeSpent : 0;
  const yMax = Math.max(10, totalLimit * 1.05, maxSpent * 1.15);

  const xForDay = (day: number) =>
    points.length > 1 ? padLeft + ((day - 1) / (points.length - 1)) * plotW : padLeft;
  const yForVal = (val: number) => padTop + plotH - (val / yMax) * plotH;

  const spentLine = activePoints
    .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${xForDay(p.day).toFixed(1)} ${yForVal(p.cumulativeSpent).toFixed(1)}`)
    .join(' ');
  const spentArea =
    activePoints.length > 0
      ? `${spentLine} L ${xForDay(activePoints[activePoints.length - 1].day).toFixed(1)} ${(padTop + plotH).toFixed(1)} L ${xForDay(activePoints[0].day).toFixed(1)} ${(padTop + plotH).toFixed(1)} Z`
      : '';
  const idealLine = `M ${xForDay(1).toFixed(1)} ${yForVal(points[0].idealPaceEur).toFixed(1)} L ${xForDay(points[points.length - 1].day).toFixed(1)} ${yForVal(totalLimit).toFixed(1)}`;

  const lastPoint = activePoints[activePoints.length - 1];
  const isOverPace = Boolean(lastPoint && totalLimit > 0 && lastPoint.cumulativeSpent > lastPoint.idealPaceEur * 1.05);
  const strokeColor = lastPoint && lastPoint.cumulativeSpent > totalLimit
    ? '#E66A6A'
    : isOverPace
      ? '#E4B45C'
      : '#6EC494';

  const tickDays = [1, 8, 15, 22, points.length].filter((d, i, arr) => d <= points.length && arr.indexOf(d) === i);
  const limitY = yForVal(totalLimit);

  return (
    <div className="w-full overflow-x-auto">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full min-w-[340px] h-[160px]"
        role="img"
        aria-label="Kumulierter Ausgabenverlauf im Vergleich zur idealen Budgetlinie"
      >
        <defs>
          <linearGradient id="skSpendFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={strokeColor} stopOpacity="0.28" />
            <stop offset="100%" stopColor={strokeColor} stopOpacity="0.02" />
          </linearGradient>
        </defs>

        {/* Baseline & Mid gridlines */}
        {[0, 0.5, 1].map((frac) => {
          const val = yMax * frac;
          const y = yForVal(val);
          return (
            <g key={frac}>
              <line
                x1={padLeft}
                x2={width - padRight}
                y1={y}
                y2={y}
                stroke="rgba(245,239,243,0.08)"
                strokeWidth="1"
              />
              <text
                x={padLeft - 8}
                y={y + 3.5}
                textAnchor="end"
                className="fill-[#A896A3] text-[10px]"
              >
                {maskAmounts ? '•••' : `${Math.round(val)} €`}
              </text>
            </g>
          );
        })}

        {/* Monthly limit horizontal guide */}
        {totalLimit > 0 && (
          <line
            x1={padLeft}
            x2={width - padRight}
            y1={limitY}
            y2={limitY}
            stroke="rgba(222,107,156,0.45)"
            strokeWidth="1"
            strokeDasharray="4 4"
          />
        )}

        {/* Ideal linear pace diagonal */}
        {totalLimit > 0 && (
          <path
            d={idealLine}
            fill="none"
            stroke="rgba(207,193,203,0.45)"
            strokeWidth="1.5"
            strokeDasharray="3 4"
          />
        )}

        {/* Actual cumulative area & line */}
        {spentArea && <path d={spentArea} fill="url(#skSpendFill)" />}
        {spentLine && (
          <path
            d={spentLine}
            fill="none"
            stroke={strokeColor}
            strokeWidth="2.5"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        )}

        {/* Today marker */}
        {isCurrentMonth && lastPoint && (
          <g>
            <line
              x1={xForDay(lastPoint.day)}
              x2={xForDay(lastPoint.day)}
              y1={padTop}
              y2={padTop + plotH}
              stroke="rgba(228,180,92,0.35)"
              strokeWidth="1"
              strokeDasharray="2 3"
            />
            <circle
              cx={xForDay(lastPoint.day)}
              cy={yForVal(lastPoint.cumulativeSpent)}
              r="4.5"
              fill={strokeColor}
              stroke="#1D1620"
              strokeWidth="2"
            />
            <title>{`Tag ${lastPoint.day}: ${fmtMoney(lastPoint.cumulativeSpent)} (Ideal: ${fmtMoney(lastPoint.idealPaceEur)})`}</title>
          </g>
        )}

        {/* X axis day ticks */}
        {tickDays.map((d) => (
          <text
            key={d}
            x={xForDay(d)}
            y={height - 6}
            textAnchor="middle"
            className="fill-[#A896A3] text-[10px]"
          >
            {d}.
          </text>
        ))}
      </svg>
    </div>
  );
};

interface QuarterComparisonChartProps {
  months: QuarterlyMonthPoint[];
  selectedMonth: string;
  onSelectMonth: (ym: string) => void;
  fmtMoney: (val: number) => string;
}

export const QuarterComparisonChart: React.FC<QuarterComparisonChartProps> = ({
  months,
  selectedMonth,
  onSelectMonth,
  fmtMoney,
}) => {
  const maxVal = Math.max(
    10,
    ...months.map((m) => Math.max(m.totalLimit, m.totalSpent, m.totalCombinedSavedEur))
  );

  return (
    <div className="grid grid-cols-3 gap-3 items-end pt-3 pb-1 border-b border-[#F5EFF3]/[0.08]">
      {months.map((m) => {
        const spentH = m.totalSpent > 0 ? Math.max(6, Math.round((m.totalSpent / maxVal) * 104)) : 0;
        const savedH =
          m.totalCombinedSavedEur > 0
            ? Math.max(6, Math.round((m.totalCombinedSavedEur / maxVal) * 104))
            : 0;
        const limitBottom = Math.min(104, Math.round((m.totalLimit / maxVal) * 104));
        const isOver = m.totalSpent > m.totalLimit;
        const isActive = m.yearMonth === selectedMonth;

        return (
          <button
            key={m.yearMonth}
            type="button"
            onClick={() => onSelectMonth(m.yearMonth)}
            className={`group flex flex-col items-center gap-2 rounded-lg px-2 py-2 transition-colors ${
              isActive ? 'bg-[#6D214F]/25 ring-1 ring-[#C94B82]/50' : 'hover:bg-[#241B28]/70'
            }`}
          >
            <div className="relative h-[112px] w-full max-w-[110px] flex items-end justify-center gap-2">
              {m.totalLimit > 0 && (
                <div
                  className="absolute left-0 right-0 border-t border-dashed border-[#E4B45C]/65 pointer-events-none"
                  style={{ bottom: `${limitBottom}px` }}
                  title={`Monatslimit: ${fmtMoney(m.totalLimit)}`}
                />
              )}
              <div className="w-7 flex flex-col items-center justify-end">
                {spentH > 0 ? (
                  <div
                    className={`w-full rounded-t-md transition-all ${isOver ? 'bg-[#E66A6A]' : 'bg-[#C94B82]'}`}
                    style={{ height: `${spentH}px` }}
                    title={`Ausgaben: ${fmtMoney(m.totalSpent)}`}
                  />
                ) : (
                  <div className="w-full h-1 rounded bg-[#2B2130]" />
                )}
              </div>
              <div className="w-7 flex flex-col items-center justify-end">
                {savedH > 0 ? (
                  <div
                    className={`w-full rounded-t-md transition-all ${
                      m.isEstimated ? 'bg-[#6EC494]/65 border border-dashed border-[#6EC494]' : 'bg-[#6EC494]'
                    }`}
                    style={{ height: `${savedH}px` }}
                    title={`Ersparnis: ${m.isEstimated ? 'ca. ' : ''}${fmtMoney(m.totalCombinedSavedEur)}`}
                  />
                ) : (
                  <div className="w-full h-1 rounded bg-[#2B2130]" />
                )}
              </div>
            </div>
            <div className="text-center leading-tight">
              <p className={`text-xs font-semibold ${isActive ? 'text-[#FAF5F8]' : 'text-[#F5EFF3]'}`}>
                {m.shortLabel}
              </p>
              <p className="text-[10px] text-[#A896A3] tabular-nums mt-0.5">
                {m.hasData ? fmtMoney(m.totalSpent) : m.isFutureMonth ? 'offen' : 'leer'}
              </p>
            </div>
          </button>
        );
      })}
    </div>
  );
};
