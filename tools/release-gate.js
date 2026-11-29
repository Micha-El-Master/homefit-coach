#!/usr/bin/env node
// Porte de validation MÉDICALE avant mise en production (sous-lot 0b-5).
//
// Tant qu'un paramètre de sécurité reste « provisional » (règle de produit non validée par un professionnel de santé ou du sport),
// la production est BLOQUÉE. Ce script ne valide rien lui-même : il lit l'état déclaré dans le code et refuse la livraison.
//   node tools/release-gate.js                rapport (code 0) : développement et revue ; liste les validations en attente
//   node tools/release-gate.js --production   porte stricte (code 1 tant qu'une validation manque) ; aussi HOMEFIT_PRODUCTION=1
//
// Un élément n'est « validé » que s'il porte status:'validated' ET validatedBy ET validatedOn (qui a validé, quand). Basculer seulement
// le statut ne suffit pas : l'élément reste en attente. Aucune validation médicale n'est simulée ici.
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT_DEFAULT = path.join(__dirname, '..');
const FILES = ['js/safety.js', 'js/safety-intensity.js', 'js/safety-policy.js'];

function loadRegistries(root = ROOT_DEFAULT) {
  const context = vm.createContext({ console, globalThis: undefined });
  context.globalThis = context;
  FILES.forEach((file) => vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), context, { filename: file }));
  return {
    parameters: vm.runInContext('SAFETY_POLICY_PARAMETERS', context),
    intensities: vm.runInContext('SAFETY_INTENSITY_REGISTRY', context),
    activities: vm.runInContext('SAFETY_ACTIVITIES', context),
  };
}

const isValidated = (entry) => !!entry && entry.status === 'validated' && typeof entry.validatedBy === 'string' && entry.validatedBy.trim() !== ''
  && typeof entry.validatedOn === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(entry.validatedOn);

// Éléments en attente de validation, par catégorie.
function collectPending(root = ROOT_DEFAULT) {
  const registries = loadRegistries(root);
  const pending = [];
  Object.entries(registries).forEach(([category, entries]) => {
    Object.entries(entries).forEach(([id, entry]) => { if (!isValidated(entry)) pending.push({ category, id, status: entry && entry.status }); });
  });
  return pending;
}

function summarize(pending) {
  const by = {};
  pending.forEach((p) => { by[p.category] = (by[p.category] || 0) + 1; });
  return by;
}

module.exports = { FILES, loadRegistries, collectPending, summarize, isValidated };

if (require.main === module) {
  const production = process.argv.includes('--production') || process.env.HOMEFIT_PRODUCTION === '1';
  const pending = collectPending(process.env.HOMEFIT_ROOT || ROOT_DEFAULT);
  const by = summarize(pending);
  const line = Object.entries(by).map(([k, n]) => `${n} ${k}`).join(', ') || 'aucun';
  if (!pending.length) {
    console.log('Porte médicale : tous les paramètres sont validés (qui + quand).');
  } else if (production) {
    console.error(`PRODUCTION BLOQUÉE : validations médicales en attente (${line}).`);
    console.error('Les règles provisoires de produit ne sont pas des recommandations médicales. Voir docs/safety-policy-provisional.md (§4).');
    process.exit(1);
  } else {
    console.log(`Porte médicale (mode développement) : validations en attente (${line}). La production resterait BLOQUÉE.`);
  }
}
