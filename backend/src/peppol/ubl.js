'use strict';
/**
 * Génération du XML UBL 2.1 — PEPPOL BIS Billing 3.0 (EN 16931).
 * Entrée : la réponse de lireFacture() + les paramètres du vendeur. Aucun calcul de montant ici
 * sauf la mise en forme ; la ventilation par taux vient de lecture.js (TC-12).
 */
const { versDecimal, enCentimes, normaliserTaux } = require('./montants');
const { normaliserBce, communicationStructuree } = require('./identifiants');

const CUSTOMIZATION_ID = 'urn:cen.eu:en16931:2017#compliant#urn:fdc:peppol.eu:2017:poacc:billing:3.0';
const PROFILE_ID = 'urn:fdc:peppol.eu:2017:poacc:billing:01:1.0';
const SCHEME_BE_ENTREPRISE = '0208'; // Numéro d'entreprise belge (BCE/KBO)

function esc(v) {
  return String(v ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

/** Date JS ou 'YYYY-MM-DD' → 'YYYY-MM-DD' (jour local, sans décalage UTC). */
function dateIso(d) {
  if (!d) return null;
  if (d instanceof Date) {
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }
  return String(d).slice(0, 10);
}

function ajouterJours(iso, jours) {
  const [y, m, j] = iso.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1, j + jours));
  return d.toISOString().slice(0, 10);
}

/** Catégorie de TVA (BT-118 / BT-151) : S = taux standard ou réduit ; Z = taux zéro. */
function categorie(taux) {
  return Number(taux) === 0 ? 'Z' : 'S';
}

function montant(centimes) {
  return `currencyID="EUR">${versDecimal(centimes)}`;
}

function partie({ endpoint, nom, rue, codePostal, ville, pays, tva, bce }) {
  return `
    <cac:Party>
      <cbc:EndpointID schemeID="${SCHEME_BE_ENTREPRISE}">${esc(endpoint)}</cbc:EndpointID>
      <cac:PartyName><cbc:Name>${esc(nom)}</cbc:Name></cac:PartyName>
      <cac:PostalAddress>
        <cbc:StreetName>${esc(rue)}</cbc:StreetName>
        <cbc:CityName>${esc(ville)}</cbc:CityName>
        <cbc:PostalZone>${esc(codePostal)}</cbc:PostalZone>
        <cac:Country><cbc:IdentificationCode>${esc(pays || 'BE')}</cbc:IdentificationCode></cac:Country>
      </cac:PostalAddress>
      <cac:PartyTaxScheme>
        <cbc:CompanyID>${esc(tva)}</cbc:CompanyID>
        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>
      </cac:PartyTaxScheme>
      <cac:PartyLegalEntity>
        <cbc:RegistrationName>${esc(nom)}</cbc:RegistrationName>
        <cbc:CompanyID schemeID="${SCHEME_BE_ENTREPRISE}">${esc(bce)}</cbc:CompanyID>
      </cac:PartyLegalEntity>
    </cac:Party>`;
}

/**
 * @param {object} doc     réponse de lireFacture()
 * @param {object} vendeur ligne de parametre_vendeur
 * @returns {string} XML UBL
 */
function genererUbl(doc, vendeur) {
  const { facture, client, lignes, ventilation } = doc;
  const emission = dateIso(facture.dateEmission) || dateIso(new Date());
  const echeance = dateIso(facture.dateEcheance) || ajouterJours(emission, Number(vendeur.delai_paiement_j ?? 30));
  const bceVendeur = normaliserBce(vendeur.numero_entreprise);
  // Adresse PEPPOL du vendeur (EndpointID) : son identifiant de participant enregistré chez le point
  // d'accès (societe.identifiant_peppol, ex. « 0208:0777000089 » attribué par Peppyrus en test) ;
  // à défaut, son numéro d'entreprise.
  const endpointVendeur = vendeur.identifiant_peppol
    ? String(vendeur.identifiant_peppol).trim().replace(/^\d{4}:/, '')
    : bceVendeur;
  const bceClient = normaliserBce(client.numeroEntreprise);

  const sousTotaux = ventilation.parTaux.map((g) => `
    <cac:TaxSubtotal>
      <cbc:TaxableAmount ${montant(g.base)}</cbc:TaxableAmount>
      <cbc:TaxAmount ${montant(g.tva)}</cbc:TaxAmount>
      <cac:TaxCategory>
        <cbc:ID>${categorie(g.taux)}</cbc:ID>
        <cbc:Percent>${g.taux}</cbc:Percent>
        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>
      </cac:TaxCategory>
    </cac:TaxSubtotal>`).join('');

  const lignesXml = lignes.map((l, i) => {
    const taux = normaliserTaux(l.tva);
    return `
  <cac:InvoiceLine>
    <cbc:ID>${i + 1}</cbc:ID>
    <cbc:InvoicedQuantity unitCode="${esc(l.unite || 'C62')}">${esc(String(Number(l.quantite)))}</cbc:InvoicedQuantity>
    <cbc:LineExtensionAmount ${montant(enCentimes(l.montant_ht))}</cbc:LineExtensionAmount>
    <cac:Item>
      <cbc:Name>${esc(String(l.designation || '').trim())}</cbc:Name>
      <cac:ClassifiedTaxCategory>
        <cbc:ID>${categorie(taux)}</cbc:ID>
        <cbc:Percent>${taux}</cbc:Percent>
        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>
      </cac:ClassifiedTaxCategory>
    </cac:Item>
    <cac:Price>
      <cbc:PriceAmount ${montant(enCentimes(l.prix_unitaire))}</cbc:PriceAmount>
    </cac:Price>
  </cac:InvoiceLine>`;
  }).join('');

  const ttc = ventilation.totalHt + ventilation.totalTva;

  return `<?xml version="1.0" encoding="UTF-8"?>
<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"
         xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2"
         xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
  <cbc:CustomizationID>${CUSTOMIZATION_ID}</cbc:CustomizationID>
  <cbc:ProfileID>${PROFILE_ID}</cbc:ProfileID>
  <cbc:ID>${esc(facture.numero)}</cbc:ID>
  <cbc:IssueDate>${emission}</cbc:IssueDate>
  <cbc:DueDate>${echeance}</cbc:DueDate>
  <cbc:InvoiceTypeCode>380</cbc:InvoiceTypeCode>
  <cbc:DocumentCurrencyCode>EUR</cbc:DocumentCurrencyCode>
  <cbc:BuyerReference>${esc(facture.numero)}</cbc:BuyerReference>
  <cac:AccountingSupplierParty>${partie({
    endpoint: endpointVendeur, nom: vendeur.raison_sociale, rue: vendeur.rue, codePostal: vendeur.code_postal,
    ville: vendeur.ville, pays: vendeur.pays, tva: String(vendeur.numero_tva).toUpperCase(), bce: bceVendeur,
  })}
  </cac:AccountingSupplierParty>
  <cac:AccountingCustomerParty>${partie({
    endpoint: bceClient, nom: client.nom, rue: client.adresse, codePostal: client.codePostal,
    ville: client.ville, pays: client.pays, tva: `BE${bceClient}`, bce: bceClient,
  })}
  </cac:AccountingCustomerParty>
  <cac:PaymentMeans>
    <cbc:PaymentMeansCode>30</cbc:PaymentMeansCode>
    <cbc:PaymentID>${communicationStructuree(facture.numero)}</cbc:PaymentID>
    <cac:PayeeFinancialAccount>
      <cbc:ID>${esc(String(vendeur.iban).replace(/\s/g, '').toUpperCase())}</cbc:ID>${vendeur.bic ? `
      <cac:FinancialInstitutionBranch><cbc:ID>${esc(vendeur.bic)}</cbc:ID></cac:FinancialInstitutionBranch>` : ''}
    </cac:PayeeFinancialAccount>
  </cac:PaymentMeans>
  <cac:PaymentTerms><cbc:Note>Paiement à ${Number(vendeur.delai_paiement_j ?? 30)} jours</cbc:Note></cac:PaymentTerms>
  <cac:TaxTotal>
    <cbc:TaxAmount ${montant(ventilation.totalTva)}</cbc:TaxAmount>${sousTotaux}
  </cac:TaxTotal>
  <cac:LegalMonetaryTotal>
    <cbc:LineExtensionAmount ${montant(ventilation.totalHt)}</cbc:LineExtensionAmount>
    <cbc:TaxExclusiveAmount ${montant(ventilation.totalHt)}</cbc:TaxExclusiveAmount>
    <cbc:TaxInclusiveAmount ${montant(ttc)}</cbc:TaxInclusiveAmount>
    <cbc:PayableAmount ${montant(ttc)}</cbc:PayableAmount>
  </cac:LegalMonetaryTotal>${lignesXml}
</Invoice>
`;
}

module.exports = { genererUbl, CUSTOMIZATION_ID, PROFILE_ID, dateIso };
