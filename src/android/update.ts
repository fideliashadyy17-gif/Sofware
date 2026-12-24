/** Vrai si la version `a` est plus récente que `b`. */
export const newer = (a: string, b: string) => { const n = (v: string) => v.split('-')[0].split('.').map(Number), x = n(a), y = n(b); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
