// Tests unitaires des calculs de TVA (partie 3) — lancer : npx jest tests/tva.unit.test.js
const t = require('../src/utils/tva');

describe('Arrondis et conversions', () => {
  test('conversion en centimes sans erreur de virgule', () => {
    expect(t.toCents('2500.00')).toBe(250000);
    expect(t.toCents(0.1 + 0.2)).toBe(30);
    expect(t.toCents('-105.5')).toBe(-10550);
  });
  test('TVA arrondie au centime, demi-centime vers le haut', () => {
    expect(t.tvaSurBase(250000, 21)).toBe(52500);   // 2 500 € à 21 % = 525 €
    expect(t.tvaSurBase(5400, 21)).toBe(1134);      // 54 € à 21 % = 11,34 €
    expect(t.tvaSurBase(250, 6)).toBe(15);          // 2,50 € à 6 % = 0,15 €
    expect(t.tvaSurBase(-50000, 21)).toBe(-10500);  // note de crédit
  });
});

describe('Exemple du professeur : acompte de 30 % (correction du livrable 2)', () => {
  const devis = [{ taux: 21, base: '180.00' }, { taux: 0, base: '1995.00' }];
  const r = t.calculerEtape(devis, 30);
  test('bases taux par taux', () => {
    expect(r.lignes).toEqual([{ taux: 21, base: 54, tva: 11.34 }, { taux: 0, base: 598.5, tva: 0 }]);
  });
  test('11,34 € de TVA et 663,84 € à payer', () => {
    expect(r.total_ht).toBe(652.5);
    expect(r.total_tva).toBe(11.34);
    expect(r.total_ttc).toBe(663.84);
  });
  test('le taux moyen (1,74 %) donnerait un mauvais résultat', () => {
    expect(t.tvaSurBase(65250, 1.74)).toBe(1135); // 11,35 € : c'est l'erreur à éviter
  });
});

describe('Facturation par étapes (SC-7) : devis de 2 500 € HT à 21 %', () => {
  const devis = [{ taux: 21, base: 2500 }];
  test('acompte 40 %', () => expect(t.calculerEtape(devis, 40)).toMatchObject({ total_ht: 1000, total_tva: 210, total_ttc: 1210 }));
  test('avancement 20 %', () => expect(t.calculerEtape(devis, 20)).toMatchObject({ total_ht: 500, total_tva: 105, total_ttc: 605 }));
});

describe('Périodes', () => {
  test('trimestre 4 de 2026', () => {
    expect(t.bornesPeriode({ annee: 2026, periodicite: 'trimestrielle', numero: 4 }))
      .toEqual({ periodicite: 'trimestrielle', debut: '2026-10-01', fin: '2026-12-31', libelle: 'T4 2026' });
  });
  test('février 2028 (année bissextile)', () => {
    expect(t.bornesPeriode({ annee: 2028, periodicite: 'mensuelle', numero: 2 }).fin).toBe('2028-02-29');
  });
  test('trimestre 5 refusé', () => {
    expect(() => t.bornesPeriode({ annee: 2026, periodicite: 'trimestrielle', numero: 5 })).toThrow('Trimestre invalide');
  });
});

describe('État de TVA', () => {
  const ventes = t.calculerFacturesVente([
    { id_facture: 1, numero_facture: 'F1', type_document: 'facture', taux: 21, base: '2500.00', remise: 0 },
    { id_facture: 2, numero_facture: 'F2', type_document: 'facture', taux: 6, base: '1000.00', remise: 0 },
    { id_facture: 2, numero_facture: 'F2', type_document: 'facture', taux: 21, base: '200.00', remise: 0 },
    { id_facture: 3, numero_facture: 'NC1', type_document: 'note_credit', taux: 21, base: '500.00', remise: 0 },
  ]);
  const achats = t.calculerFacturesAchat([
    { id_facture_achat: 10, numero_fournisseur: 'A1', taux: 21, base: '3000.00', pourcentage_deductible: '100' },
    { id_facture_achat: 11, numero_fournisseur: 'A2', taux: 21, base: '100.00', pourcentage_deductible: '50' },
  ]);
  const etat = t.construireEtat(ventes, achats);
  test('TVA due par taux, note de crédit déduite', () => {
    expect(etat.ventes).toEqual([{ taux: 21, base: 2200, tva: 462 }, { taux: 6, base: 1000, tva: 60 }]);
    expect(etat.totaux.tva_due).toBe(522);
  });
  test('TVA déductible avec pourcentage (50 % de 21 € = 10,50 €)', () => {
    expect(etat.achats).toEqual([{ taux: 21, base: 3100, tva: 651, tva_deductible: 640.5 }]);
  });
  test('solde = due − déductible', () => {
    expect(etat.totaux.solde).toBe(-118.5);
    expect(etat.totaux.sens).toBe('à récupérer');
  });
  test('remise globale répartie au prorata des bases', () => {
    const f = t.calculerFacturesVente([
      { id_facture: 9, numero_facture: 'F9', type_document: 'facture', taux: 21, base: '300.00', remise: '30.00' },
      { id_facture: 9, numero_facture: 'F9', type_document: 'facture', taux: 6, base: '100.00', remise: '30.00' },
    ]).get(9);
    expect(f.parTaux.get(21)).toEqual({ base: 27750, tva: 5828 }); // 300 − 22,50 = 277,50 ; TVA 58,28
    expect(f.parTaux.get(6)).toEqual({ base: 9250, tva: 555 });    // 100 − 7,50 = 92,50 ; TVA 5,55
  });
});

describe('Concordance factures / écritures', () => {
  const ventes = t.calculerFacturesVente([
    { id_facture: 1, numero_facture: 'F1', type_document: 'facture', taux: 21, base: '2500.00', remise: 0 },
    { id_facture: 2, numero_facture: 'F2', type_document: 'facture', taux: 21, base: '400.00', remise: 0 },
  ]);
  const achats = new Map();
  test('facture sans écriture : écart signalé', () => {
    const c = t.controlerConcordance({ facturesVente: ventes, facturesAchat: achats,
      stockeesVente: [{ id_facture: 1, montant_tva: '525.00' }, { id_facture: 2, montant_tva: '84.00' }], stockeesAchat: [],
      ecrituresVente: [{ id_facture: 1, tva: '525.00' }], ecrituresAchat: [], total451: '525.00', total411: '0' });
    expect(c.statut).toBe('ecart');
    expect(c.anomalies.map((a) => a.type)).toEqual(['facture_non_comptabilisee']);
    expect(c.totaux.ecart_ventes).toBe(-84);
  });
  test('tout est comptabilisé : concordant', () => {
    const c = t.controlerConcordance({ facturesVente: ventes, facturesAchat: achats,
      stockeesVente: [{ id_facture: 1, montant_tva: '525.00' }, { id_facture: 2, montant_tva: '84.00' }], stockeesAchat: [],
      ecrituresVente: [{ id_facture: 1, tva: '525.00' }, { id_facture: 2, tva: '84.00' }], ecrituresAchat: [], total451: '609.00', total411: '0' });
    expect(c.statut).toBe('concordant');
    expect(c.anomalies).toEqual([]);
  });
});
