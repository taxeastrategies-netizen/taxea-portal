import NativeSelect from '@/components/ui/NativeSelect';
import { exerciseYears } from '@/lib/exerciseYears.mjs';

const MONTHS = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const rollingPeriods = [
  { value: '7d', label: '7 días' },
  { value: '30d', label: '30 días' },
  { value: '90d', label: '90 días' },
  { value: '365d', label: '365 días' },
];

export function reportingPeriodOptions(year, today, { rolling = false } = {}) {
  const currentYear = Number(today.slice(0, 4));
  const current = year === currentYear;
  const currentMonth = current ? Number(today.slice(5, 7)) : 12;
  const currentQuarter = Math.ceil(currentMonth / 3);
  const months = MONTHS.slice(0, currentMonth).map((month, index) => {
    const monthNumber = index + 1;
    const inProgress = current && monthNumber === currentMonth;
    return {
      value: inProgress ? 'mtd' : `${year}-${String(monthNumber).padStart(2, '0')}`,
      label: `${month} ${year}${inProgress ? ' · en curso' : ''}`,
    };
  }).reverse();
  const quarters = Array.from({ length: currentQuarter }, (_, index) => {
    const quarter = currentQuarter - index;
    return {
      value: `${year}-T${quarter}`,
      label: `${quarter}.º trimestre ${year}${current && quarter === currentQuarter ? ' · en curso' : ''}`,
    };
  });
  const annual = current ? { value: 'ytd', label: `Acumulado de ${year}` } : { value: String(year), label: `Ejercicio completo ${year}` };
  return { months, quarters, annual, rolling: current && rolling ? rollingPeriods : [], currentYear };
}

export default function ReportingPeriodSelect({ id, year, onYearChange, period, onPeriodChange, options }) {
  const inputStyle = 'h-10 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground';
  return (
    <div className="flex flex-wrap gap-2">
      <label htmlFor={id + '-year'} className="min-w-24 flex-1 space-y-1">
        <span className="block text-xs font-medium text-muted-foreground">Ejercicio</span>
        <NativeSelect id={id + '-year'} value={year} onChange={event => onYearChange(Number(event.currentTarget.value))} className={inputStyle}>
          {exerciseYears(options.currentYear).map(option => <option key={option} value={option}>{option}</option>)}
        </NativeSelect>
      </label>
      <label htmlFor={id + '-period'} className="min-w-44 flex-[2] space-y-1">
        <span className="block text-xs font-medium text-muted-foreground">Periodo contable</span>
        <NativeSelect id={id + '-period'} value={period} onChange={event => onPeriodChange(event.currentTarget.value)} className={inputStyle}>
          {options.rolling.length > 0 && <optgroup label="Últimos días">
            {options.rolling.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
          </optgroup>}
          <optgroup label="Mes">
            {options.months.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
          </optgroup>
          <optgroup label="Trimestre">
            {options.quarters.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
          </optgroup>
          <option value={options.annual.value}>{options.annual.label}</option>
        </NativeSelect>
      </label>
    </div>
  );
}
