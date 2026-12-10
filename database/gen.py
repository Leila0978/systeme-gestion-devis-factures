G='#1e5c4a'; O='#c2571b'; Z='#8a8a8a'
def ent(n,color,attrs,pk=True,sub=None):
    rows=''.join(f'<TR><TD ALIGN="LEFT">{("<U>"+a+"</U>") if (i==0 and pk) else a}</TD></TR>' for i,a in enumerate(attrs))
    s=f'<TR><TD><FONT POINT-SIZE="10"><I>{sub}</I></FONT></TD></TR>' if sub else ''
    return f'  {n} [shape=plain, label=<<TABLE BORDER="1" COLOR="{color}" CELLBORDER="0" CELLSPACING="0" CELLPADDING="2"><TR><TD BGCOLOR="{color}"><FONT COLOR="white"><B>{n}</B></FONT></TD></TR>{s}{rows}</TABLE>>];\n'
def mcd(name,ents,assocs,extra=''):
    s='graph G {\n  graph [rankdir=TB, nodesep=0.3, ranksep=0.35, splines=true, fontname="Helvetica"];\n  node [fontname="Helvetica", fontsize=12]; edge [fontname="Helvetica", fontsize=12, fontcolor="#b00020", color="#555555"];\n'
    for e in ents: s+=ent(*e)
    for i,(verb,legs) in enumerate(assocs):
        a=f'A{i}'
        s+=f'  {a} [shape=ellipse, style=filled, fillcolor="#fff3d1", color="#d4a017", label="{verb}"];\n'
        for j,(e,card,up) in enumerate(legs):
            s+=(f'  {e} -- {a} [label=" {card} "];\n' if up else f'  {a} -- {e} [label=" {card} "];\n')
    s+=extra+'}\n'
    open(name+'.dot','w').write(s)

# ---------- Figure 2.2
E=[('EXERCICE',O,['id_exercice','date_début, date_fin','clôture']),
 ('PERIODE',O,['id_période','type (mois | trimestre)','date_début, date_fin','date_limite_modification','date_clôture']),
 ('JOURNAL',O,['id_journal','code (VEN | ACH | OD | BAN)','libellé, actif']),
 ('ECRITURE',O,['id_écriture','numéro (unique)','date_écriture, libellé','statut (brouillon | validée)','date_validation','référence_virement (0,1)']),
 ('LIGNE_ECRITURE',O,['id_ligne_écriture','débit, crédit','libellé']),
 ('COMPTE_COMPTABLE',O,['id_compte','numéro (400, 451, 700…)','libellé, classe, type, actif']),
 ('FOURNISSEUR',O,['id_fournisseur','nom, adresse, email','numéro_entreprise, numéro_tva','iban, actif']),
 ('FACTURE_ACHAT',O,['id_facture_achat','numéro_fournisseur','date_facture, date_échéance','format_reçu','montant_ht, tva_déductible, montant_ttc']),
 ('LIGNE_FACTURE_ACHAT',O,['id_ligne_facture_achat','libellé, base_ht','pourcentage_déductible']),
 ('JOURNAL_AUDIT',O,['id_audit','date_action, action','entité, id_entité','ancienne_valeur, nouvelle_valeur']),
 ('FACTURE',Z,['voir figure 2.1'],False),('UTILISATEUR',Z,['voir figure 2.1'],False),('TAUX_TVA',Z,['voir figure 2.1'],False)]
A=[('Découper',[('EXERCICE','1,N',True),('PERIODE','1,1',False)]),
 ('Regrouper',[('PERIODE','0,N',True),('ECRITURE','1,1',False)]),
 ('Enregistrer',[('JOURNAL','0,N',True),('ECRITURE','1,1',False)]),
 ('Comptabiliser',[('FACTURE','0,1',True),('ECRITURE','0,1',False)]),
 ('Comptabiliser\\n(achat)',[('FACTURE_ACHAT','0,1',True),('ECRITURE','0,1',False)]),
 ('Comporter',[('ECRITURE','1,N',True),('LIGNE_ECRITURE','1,1',False)]),
 ('Mouvementer',[('LIGNE_ECRITURE','1,1',True),('COMPTE_COMPTABLE','0,N',False)]),
 ('Rembourser',[('FACTURE','0,N (note de crédit)',True),('ECRITURE','0,1 (banque)',False)]),
 ('Corriger',[('ECRITURE','0,1 (origine)',True),('ECRITURE','0,1 (correction)',True)]),
 ('Envoyer',[('FOURNISSEUR','0,N',True),('FACTURE_ACHAT','1,1',False)]),
 ('Détailler',[('FACTURE_ACHAT','1,N',True),('LIGNE_FACTURE_ACHAT','1,1',False)]),
 ('Soumettre',[('LIGNE_FACTURE_ACHAT','1,1',True),('TAUX_TVA','0,N',False)]),
 ('Valider',[('UTILISATEUR','0,N',True),('ECRITURE','1,1',False)]),
 ('Réaliser',[('UTILISATEUR','0,N',True),('JOURNAL_AUDIT','1,1',False)])]
mcd('figure_2_2_mcd_compta',E,A)

# ---------- Figure 2.1
E=[('UTILISATEUR',G,['id_utilisateur','nom, prénom, email','mot_de_passe, rôle','téléphone, actif, dates']),
 ('CLIENT',G,['id_client','nom, prénom, email, téléphone','adresse, code_postal, ville, pays','numéro_tva, numéro_entreprise','type_client, actif, notes']),
 ('SOCIETE',O,['id_société','nom, adresse','numéro_entreprise, numéro_tva','iban, identifiant_peppol','périodicité_tva']),
 ('DEVIS',G,['id_devis','numéro_devis, dates','statut, remise, taux_tva','montant_ht, montant_tva, montant_ttc','conditions_règlement, notes','+ date_acceptation']),
 ('LIGNE_DEVIS',G,['id_ligne_devis','ordre, quantité, prix_unitaire','tva, total_ligne, description','intitulé, unité, classification']),
 ('FACTURE',G,['id_facture','numéro_facture, dates','statut_paiement, montants, remise','type_document, type_facture','pourcentage, statut_document, motif','+ version']),
 ('LIGNE_FACTURE',G,['id_ligne_facture','ordre, quantité, prix_unitaire','tva, total_ligne, description','intitulé, unité, classification']),
 ('AVENANT',O,['id_avenant','numéro_avenant (à confirmer)','date_création, motif','statut, date_acceptation']),
 ('LIGNE_AVENANT',O,['id_ligne_avenant','intitulé, unité','quantité, prix_unitaire']),
 ('TRANSMISSION_PEPPOL',O,['id_transmission','type_document, statut','identifiant_destinataire','référence, erreur, tentatives, dates']),
 ('PRESTATION_SERVICE',Z,['id_prestation','code, nom, catégorie','unité, prix_unitaire, tva']),
 ('TAUX_TVA',O,['id_taux','taux, régime, libellé','mention_légale, actif'])]
A=[('Demander',[('CLIENT','0,N',True),('DEVIS','1,1',False)]),
 ('Établir',[('UTILISATEUR','0,N',True),('DEVIS','1,1',False)]),
 ('Rattacher',[('CLIENT','0,1',True),('UTILISATEUR','0,N',True)]),
 ('Désigner',[('UTILISATEUR','0,1',True),('CLIENT','0,N',True)]),
 ('Contenir',[('DEVIS','0,N',True),('LIGNE_DEVIS','1,1',False)]),
 ('Facturer à',[('CLIENT','0,N',True),('FACTURE','1,1',False)]),
 ('Émettre',[('UTILISATEUR','0,N',True),('FACTURE','1,1',False)]),
 ('Vendre',[('SOCIETE','0,N',True),('FACTURE','1,1',False)]),
 ('Donner lieu',[('DEVIS','0,N',True),('FACTURE','0,1',False)]),
 ('Compléter',[('DEVIS','0,N',True),('AVENANT','1,1',False)]),
 ('Rédiger',[('UTILISATEUR','0,N',True),('AVENANT','1,1',False)]),
 ('Comporter',[('AVENANT','1,N',True),('LIGNE_AVENANT','1,1',False)]),
 ('Détailler',[('FACTURE','1,N',True),('LIGNE_FACTURE','1,1',False)]),
 ('Corriger',[('FACTURE','0,1 (note)',True),('FACTURE','0,N (origine)',True)]),
 ('Remplacer',[('FACTURE','0,1 (nouvelle)',True),('FACTURE','0,1 (remplacée)',True)]),
 ('Transmettre',[('FACTURE','0,N',True),('TRANSMISSION_PEPPOL','1,1',False)]),
 ('Déclencher',[('UTILISATEUR','0,N',True),('TRANSMISSION_PEPPOL','1,1',False)]),
 ('Référencer',[('LIGNE_DEVIS','0,1',True),('PRESTATION_SERVICE','0,N',False)]),
 ('Référencer ',[('LIGNE_FACTURE','0,1',True),('PRESTATION_SERVICE','0,N',False)]),
 ('Soumettre',[('LIGNE_DEVIS','1,1',True),('TAUX_TVA','0,N',False)]),
 ('Soumettre ',[('LIGNE_FACTURE','1,1',True),('TAUX_TVA','0,N',False)]),
 ('Soumettre  ',[('LIGNE_AVENANT','1,1',True),('TAUX_TVA','0,N',False)])]
mcd('figure_2_1_mcd_ventes',E,A)

# ---------- MLD style cours : (PK) / (FK), liens 1 - n
def mld(name,tables,links):
    s='digraph G {\n graph [rankdir=LR, nodesep=0.25, ranksep=0.7, fontname="Helvetica"]; node [shape=plain, fontname="Helvetica", fontsize=12]; edge [fontname="Helvetica", fontsize=11, color="#555555", dir=none];\n'
    for t,cols in tables:
        rows=''.join(f'<TR><TD ALIGN="LEFT">- {c}</TD></TR>' for c in cols)
        s+=f' {t} [label=<<TABLE BORDER="1" CELLBORDER="0" CELLSPACING="0" CELLPADDING="2"><TR><TD BGCOLOR="#cfe3f7"><B>{t}</B></TD></TR>{rows}</TABLE>>];\n'
    for a,b,*c in links:
        s+=f' {a} -> {b} [taillabel="1", headlabel="{c[0] if c else "n"}", labeldistance=1.6];\n'
    open(name+'.dot','w').write(s+'}\n')
mld('figure_mld_compta_a22',[
 ('exercice',['id_exercice (PK)','date_debut','date_fin','cloture']),
 ('periode',['id_periode (PK)','type','date_debut, date_fin','date_limite_modification','date_cloture','id_exercice (FK)']),
 ('journal',['id_journal (PK)','code','libelle, actif']),
 ('utilisateur',['id_utilisateur (PK)','…']),
 ('facture',['id_facture (PK)','…','version','id_devis (FK)','id_facture_corrigee (FK)','id_facture_remplacee (FK, unique)']),
 ('facture_achat',['id_facture_achat (PK)','…','id_fournisseur (FK)']),
 ('devis',['id_devis (PK)','…','date_acceptation']),
 ('avenant',['id_avenant (PK)','numero_avenant','motif, statut, dates','id_devis (FK)','id_utilisateur (FK)']),
 ('ligne_avenant',['id_ligne_avenant (PK)','intitule, unite','quantite, prix_unitaire','id_avenant (FK)','id_taux (FK)']),
 ('ecriture',['id_ecriture (PK)','numero, date_ecriture, libelle','statut, date_validation','id_journal (FK)','id_periode (FK)','id_utilisateur (FK)','id_facture (FK, unique)','id_facture_achat (FK, unique)','id_ecriture_corrigee (FK, unique)','id_note_credit_remboursement (FK)','reference_virement (unique)']),
 ('ligne_ecriture',['id_ligne_ecriture (PK)','debit, credit, libelle','id_ecriture (FK)','id_compte (FK)']),
 ('compte_comptable',['id_compte (PK)','numero, libelle','classe, type, actif'])],
 [('exercice','periode'),('periode','ecriture'),('journal','ecriture'),('utilisateur','ecriture'),('facture','ecriture','0..1'),('facture_achat','ecriture','0..1'),('ecriture','ligne_ecriture'),('compte_comptable','ligne_ecriture'),('devis','facture'),('devis','avenant'),('avenant','ligne_avenant')])

# ---------- Classes
def cls(n,sub,attrs,meth=(),ghost=False):
    c='#8a8a8a' if ghost else '#1e5c4a'
    s=f'<TR><TD BGCOLOR="{c}"><FONT COLOR="white"><B>{n}</B></FONT></TD></TR><TR><TD><FONT POINT-SIZE="10"><I>{sub}</I></FONT></TD></TR>'
    if attrs: s+='<HR/>'+''.join(f'<TR><TD ALIGN="LEFT">- {a}</TD></TR>' for a in attrs)
    if meth: s+='<HR/>'+''.join(f'<TR><TD ALIGN="LEFT">+ {m}</TD></TR>' for m in meth)
    return f' {n} [label=<<TABLE BORDER="1" COLOR="{c}" CELLBORDER="0" CELLSPACING="0" CELLPADDING="2">{s}</TABLE>>];\n'
def uml(name,classes,links,extra=''):
    s='digraph G {\n graph [rankdir=TB, nodesep=0.35, ranksep=0.55, fontname="Helvetica"]; node [shape=plain, fontname="Helvetica", fontsize=12]; edge [fontname="Helvetica", fontsize=11, color="#555555"];\n'
    for c in classes: s+=cls(*c)
    for a,b,ma,mb,lab,kind in links:
        k={'a':'dir=none','c':'dir=back, arrowtail=diamond','h':'dir=back, arrowtail=onormal'}[kind]
        s+=f' {a} -> {b} [{k}, taillabel="{ma}", headlabel="{mb}", label=" {lab}", labeldistance=1.7];\n'
    open(name+'.dot','w').write(s+extra+'}\n')
uml('figure_3_3_classes_ventes',[
 ('Utilisateur','table utilisateur',['id_utilisateur : entier','nom, prenom, email : texte','mot_de_passe : texte {haché}','role : Role, actif : booléen'],['verifierMotDePasse()','aLeRole(roles)']),
 ('Role','«énumération»',['super_admin','admin','comptable','client']),
 ('Client','table client',['id_client : entier','nom, prenom, email, adresse : texte','type_client, numero_tva','numero_entreprise [0..1]'],['estProfessionnel()','identifiantPeppol()']),
 ('Societe','nouvelle (vendeur)',['id_societe : entier','nom, adresse, numero_tva : texte','iban, identifiant_peppol']),
 ('Devis','table devis',['id_devis : entier','numero_devis : texte {unique}','statut, date_validite','date_acceptation [0..1]','montant_ht, montant_tva, montant_ttc'],['calculerTotaux()','envoyer()','accepter()','resteAFacturer()']),
 ('PosteDevis','table ligne_devis',['intitule, unite, classification','quantite, prix_unitaire','total_ligne {calculé}'],['montantHT()']),
 ('Avenant','nouvelle',['numero_avenant [0..1]','motif : texte','statut : propose | accepte | refuse','date_acceptation [0..1]'],['calculerTotaux()','accepter()','refuser()']),
 ('LigneAvenant','nouvelle',['intitule, unite','quantite, prix_unitaire']),
 ('Facture','table facture',['numero_facture {unique}','type_facture : acompte | avancement | solde','pourcentage [0..1]','statut : brouillon | emise','montant_ht, montant_tva, montant_ttc','version : entier'],['emettre()','totauxParTaux()','genererPdf()']),
 ('NoteCredit','facture de type note_credit',['motif : texte'],['verifierMontant()']),
 ('LigneFacture','table ligne_facture',['intitule','quantite, prix_unitaire','total_ligne {calculé}']),
 ('Fournisseur','nouvelle',['nom, adresse, email','numero_tva, iban']),
 ('FactureAchat','nouvelle',['numero_fournisseur : texte','date_facture, format_recu','montant_ht, tva_deductible, montant_ttc'],['calculerTvaDeductible()']),
 ('LigneFactureAchat','nouvelle',['libelle, base_ht','pourcentage_deductible']),
 ('TauxTva','nouvelle',['taux : 0 | 6 | 12 | 21','regime, libelle','mention_legale [0..1]','actif : booléen'])],
 [('Utilisateur','Devis','1','0..*','établit','a'),('Client','Devis','1','0..*','demande','a'),('Utilisateur','Client','0..1','0..1','possède un compte','a'),
  ('Client','Facture','1','0..*','reçoit','a'),('Societe','Facture','1','0..*','émet','a'),('Devis','Facture','0..1','0..*','donne lieu à','a'),
  ('Devis','PosteDevis','1','0..*','contient','c'),('Devis','Avenant','1','0..*','complété par','a'),('Avenant','LigneAvenant','1','1..*','détaille','c'),
  ('Facture','NoteCredit','1','0..*','corrige','a'),('Facture','NoteCredit','','','','h'),('Facture','Facture','0..1 remplacée','0..1 remplaçante','remplace','a'),
  ('Facture','LigneFacture','1','1..*','détaille','c'),('Fournisseur','FactureAchat','1','0..*','émet','a'),('FactureAchat','LigneFactureAchat','1','1..*','détaille','c'),
  ('PosteDevis','TauxTva','0..*','1','','a'),('LigneFacture','TauxTva','0..*','1','','a'),('LigneAvenant','TauxTva','0..*','1','','a'),('LigneFactureAchat','TauxTva','0..*','1','','a')],
 ' Utilisateur -> Role [style=dashed, label=" «utilise»", constraint=false];\n {rank=same; Utilisateur; Client; Societe; Fournisseur; Role}\n')
uml('figure_3_4_classes_compta',[
 ('Exercice','nouvelle',['date_debut, date_fin : date','cloture : booléen']),
 ('Periode','nouvelle (mois ou trimestre)',['type, date_debut, date_fin','date_limite_modification','date_cloture [0..1]','etat {calculé}'],['estModifiable(date)','cloturer()']),
 ('Journal','nouvelle',['code : VEN | ACH | OD | BAN','libelle']),
 ('Facture','voir figure 3.3',[],(),True),('FactureAchat','voir figure 3.3',[],(),True),('Utilisateur','voir figure 3.3',[],(),True),
 ('Ecriture','nouvelle',['numero {unique}','date_ecriture, libelle','statut : brouillon | validee','date_validation [0..1]','reference_virement [0..1]'],['estEquilibree()','valider()','contrePasser(motif)']),
 ('LigneEcriture','nouvelle',['debit, credit : décimal','libelle']),
 ('CompteComptable','nouvelle',['numero, libelle, classe','type : actif | passif | charge | produit','actif : booléen'],['solde(du, au)']),
 ('TransmissionPeppol','nouvelle (tableau 6.4)',['type_document, statut','identifiant_destinataire','reference_plateforme, message_erreur','nb_tentatives, date_envoi, date_statut'],['peutRenvoyer()']),
 ('JournalAudit','nouvelle',['action, entite, date_action','ancienne_valeur, nouvelle_valeur'])],
 [('Exercice','Periode','1','1..*','découpé en','c'),('Periode','Ecriture','1','0..*','regroupe','a'),('Journal','Ecriture','1','0..*','enregistre','a'),
  ('FactureAchat','Ecriture','0..1','0..1','comptabilisée par','a'),('Facture','Ecriture','0..1','0..1','comptabilisée par','a'),('Utilisateur','Ecriture','1','0..*','valide','a'),
  ('Ecriture','Ecriture','0..1','0..1','corrige','a'),('Facture','Ecriture','0..1','0..*','rembourse (note)','a'),('Ecriture','LigneEcriture','1','1..*','','c'),('LigneEcriture','CompteComptable','0..*','1','mouvemente','a'),
  ('Facture','TransmissionPeppol','1','0..*','transmise par','a'),('Utilisateur','TransmissionPeppol','1','0..*','déclenche','a'),('Utilisateur','JournalAudit','1','0..*','réalise','a')])
