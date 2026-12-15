/**
 * Choix d'un compte du PCMN avec recherche : on tape un numéro (« 173 ») ou un mot (« crédit »).
 * Clavier : flèches, Entrée, Échap.
 */
import React, { useRef, useState } from 'react';
import { CLASSES_PCMN, chercherComptes, parClasse } from '../utils/pcmn';

export default function ChoixCompte({ comptes, valeur, onChange }) {
  const [ouvert, setOuvert] = useState(false);
  const [texte, setTexte] = useState('');
  const [actif, setActif] = useState(0);
  const liste = useRef(null);
  const choisi = comptes.find((c) => c.numero === valeur);
  const trouves = parClasse(chercherComptes(comptes, texte));
  const aPlat = trouves.flatMap(([, cs]) => cs);

  const choisir = (c) => { onChange(c.numero); setOuvert(false); setTexte(''); };
  const bouger = (i) => {
    const k = Math.max(0, Math.min(aPlat.length - 1, i));
    setActif(k);
    liste.current?.querySelector(`[data-i="${k}"]`)?.scrollIntoView({ block: 'nearest' });
  };
  const touche = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setOuvert(true); bouger(ouvert ? actif + 1 : 0); }
    if (e.key === 'ArrowUp') { e.preventDefault(); bouger(actif - 1); }
    if (e.key === 'Enter' && ouvert && aPlat[actif]) { e.preventDefault(); choisir(aPlat[actif]); }
    if (e.key === 'Escape') { setOuvert(false); setTexte(''); }
  };

  let i = -1;
  return (
    <div className="choix-compte">
      <input role="combobox" aria-label="Compte" aria-expanded={ouvert} autoComplete="off"
        placeholder="Compte : n° ou nom"
        value={ouvert ? texte : (choisi ? `${choisi.numero} ${choisi.libelle}` : '')}
        onFocus={() => { setOuvert(true); setTexte(''); setActif(0); }}
        onBlur={() => { setOuvert(false); setTexte(''); }}
        onChange={(e) => { setTexte(e.target.value); setOuvert(true); setActif(0); }}
        onKeyDown={touche} />
      {ouvert && (
        <div className="choix-compte-liste" role="listbox" ref={liste}>
          {aPlat.length === 0 && <div className="vide">Aucun compte trouvé</div>}
          {trouves.map(([classe, cs]) => (
            <div key={classe}>
              <div className="choix-compte-classe">Classe {classe} · {CLASSES_PCMN[classe]}</div>
              {cs.map((c) => {
                i += 1;
                const k = i;
                return (
                  <div key={c.numero} role="option" data-i={k} aria-selected={k === actif}
                    className={'choix-compte-option' + (k === actif ? ' actif' : '')}
                    onMouseDown={(e) => { e.preventDefault(); choisir(c); }}>
                    <span className="code">{c.numero}</span> {c.libelle}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
