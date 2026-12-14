import { Button } from "@gestor-financeiro/ui/components/button";
import { Card } from "@gestor-financeiro/ui/components/card";
import { Checkbox } from "@gestor-financeiro/ui/components/checkbox";
import { Label } from "@gestor-financeiro/ui/components/label";
import { ChartSpline } from "lucide-react";
import { useState } from "react";

const history = [
  82, 96, 91, 121, 110, 113, 135, 127, 159, 151, 171, 162, 184.52,
];
const forecast = [
  193.12, 178, 207, 222, 213, 234, 218, 196, 211, 240, 249, 263,
];
const money = (value: number) =>
  (value * 1000).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
    maximumFractionDigits: 0,
  });

function curve(values: number[], offset: number) {
  const step = 420 / (values.length - 1);
  return values
    .map((v, i) => {
      const x = offset + i * step;
      return i === 0
        ? `M${x} ${280 - v}`
        : `C${x - step / 2} ${280 - values[i - 1]} ${x - step / 2} ${280 - v} ${x} ${280 - v}`;
    })
    .join(" ");
}

export function CashPreview() {
  const [days, setDays] = useState(30);
  const [late, setLate] = useState(false);
  const projected = forecast
    .slice(0, days / 7.5)
    .map((v, i) => (late && i >= 1 && i < 5 ? v - 40 : v));
  const balance = projected[projected.length - 1];
  const actual = curve(history, 0);
  const future = curve([184.52, ...projected], 420);
  return (
    <Card id="produto" className="gf-preview">
      <div className="gf-row">
        <h2>
          <ChartSpline size={21} />
          Fluxo de caixa
        </h2>
        <div className="gf-tabs">
          {[30, 60, 90].map((period) => (
            <Button
              variant="ghost"
              key={period}
              type="button"
              aria-pressed={days === period}
              onClick={() => setDays(period)}
            >
              {period} dias
            </Button>
          ))}
        </div>
      </div>
      <div className="gf-metrics" aria-live="polite">
        <div>
          Saldo atual<b>{money(184.52)}</b>
        </div>
        <div>
          Saldo em {days} dias
          <b>
            {money(balance)}{" "}
            <small>
              {balance >= 184.52 ? "+" : ""}
              {((balance / 184.52 - 1) * 100).toFixed(1).replace(".", ",")}%
            </small>
          </b>
        </div>
      </div>
      <div className="gf-plot">
        <svg
          viewBox="0 0 840 230"
          preserveAspectRatio="none"
          role="img"
          aria-label={`Saldo atual de R$ 184.520 e previsão de ${money(balance)} em ${days} dias`}
        >
          <defs>
            <linearGradient id="cash-fill" x2="0" y2="1">
              <stop stopColor="#629bb9" stopOpacity=".28" />
              <stop offset="1" stopColor="#629bb9" stopOpacity="0" />
            </linearGradient>
          </defs>
          {[30, 80, 130, 180, 230].map((y) => (
            <path
              key={y}
              d={`M0 ${y}H840`}
              stroke="#e8e6e2"
              strokeDasharray="4 4"
            />
          ))}
          <path
            d={`${actual} L420 230 H0Z ${future} L840 230 H420Z`}
            fill="url(#cash-fill)"
          />
          <path d="M420 0V230" stroke="#928b82" strokeDasharray="4 4" />
          <g stroke="#143854" strokeWidth="3" fill="none" strokeLinecap="round">
            <path d={actual} vectorEffect="non-scaling-stroke" />
            <path
              key={future}
              d={future}
              strokeDasharray="6 7"
              vectorEffect="non-scaling-stroke"
            />
          </g>
        </svg>
        <span>Hoje</span>
        <i />
      </div>
      <div className="gf-axis">
        <span>Há 90 dias</span>
        <span>Realizado</span>
        <span>Projetado</span>
        <span>Em {days} dias</span>
      </div>
      <Label>
        <Checkbox checked={late} onCheckedChange={setLate} /> Adiar R$ 40 mil do
        dia 15 para o dia 45
      </Label>
      <p>Simulação com dados fictícios</p>
    </Card>
  );
}
