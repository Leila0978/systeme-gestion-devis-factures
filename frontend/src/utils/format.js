// Montants au format belge : 3 025,00 €
const fmt = new Intl.NumberFormat('fr-BE', { style: 'currency', currency: 'EUR' });
export const euro = (v) => fmt.format(parseFloat(v || 0));
