#!/usr/bin/env node
// Porte de validation des règles de sécurité avant mise en production (sous-lot 0b-5, adaptée le 2026-12-01).
//
// Deux niveaux, volontairement distincts :
//   1) VALIDATION (bloquante) : chaque paramètre de sécurité, chaque classification d'intensité et chaque classement d'activité doit porter
//      status:'validated', validatedBy (qui), validatedOn (quand), validatorRole ('owner' : décision de produit du propriétaire ;
//      'professional' : professionnel de santé ou du sport) et validationBasis (référentiels sur lesquels la décision s'appuie).
//      Il manque un de ces champs : l'élément reste « en attente » et la production est BLOQUÉE.
//   2) SUPERVISION PROFESSIONNELLE (visible, NON bloquante) : professionalReview.{health,sport} = place réservée à un professionnel de santé
//      et/ou du sport. Tant qu'aucun professionnel n'a signé (status:'validated', by, on), l'élément est « en attente de supervision » : le
//      rapport l'affiche toujours, la production n'est pas bloquée. L'application fonctionne normalement pendant ce temps.
// Ce script ne valide rien lui-même : il lit l'état déclaré dans le code. Aucune validation n'est simulée ici, et le rapport dit toujours
// QUI a validé (propriétaire ou professionnel) : une validation du propriétaire n'est jamais présentée comme celle d'un professionnel.
//   node tools/release-gate.js                rapport (code 0) : développement et revue
//   node tools/release-gate.js --production   porte stricte (code 1 tant qu'une validation manque) ; aussi HOMEFIT_PRODUCTION=1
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

const ROLES = ['owner', 'professional'];
const isoDate = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
const text = (v) => typeof v === 'string' && v.trim() !== '';
const isValidated = (entry) => !!entry && entry.status === 'validated' && text(entry.validatedBy) && isoDate(entry.validatedOn)
  && ROLES.includes(entry.validatorRole) && text(entry.validationBasis);

// Une supervision professionnelle est faite si son état est « validated » avec le nom du professionnel (by) et la date (on).
const isReviewed = (review) => !!review && review.status === 'validated' && text(review.by) && isoDate(review.on);

// Éléments en attente de validation, par catégorie.
function collectPending(root = ROOT_DEFAULT) {
  const registries = loadRegistries(root);
  const pending = [];
  Object.entries(registries).forEach(([category, entries]) => {
    Object.entries(entries).forEach(([id, entry]) => { if (!isValidated(entry)) pending.push({ category, id, status: entry && entry.status }); });
  });
  return pending;
}

// Qui a validé (parmi les éléments validés) et quelle supervision professionnelle reste attendue (santé / sport).
function collectReport(root = ROOT_DEFAULT) {
  const registries = loadRegistries(root);
  const report = { total: 0, validated: 0, byRole: { owner: 0, professional: 0 }, supervision: { health: { pending: 0, done: 0 }, sport: { pending: 0, done: 0 } } };
  Object.values(registries).forEach((entries) => {
    Object.values(entries).forEach((entry) => {
      report.total += 1;
      if (isValidated(entry)) {
        report.validated += 1;
        report.byRole[entry.validatorRole] += 1;
      }
      const review = (entry && entry.professionalReview) || {};
      ['health', 'sport'].forEach((discipline) => {
        if (!(discipline in review)) return; // supervision non requise pour cette discipline
        report.supervision[discipline][isReviewed(review[discipline]) ? 'done' : 'pending'] += 1;
      });
    });
  });
  return report;
}

function summarize(pending) {
  const by = {};
  pending.forEach((p) => { by[p.category] = (by[p.category] || 0) + 1; });
  return by;
}

module.exports = { FILES, loadRegistries, collectPending, collectReport, summarize, isValidated, isReviewed };

if (require.main === module) {
  const production = process.argv.includes('--production') || process.env.HOMEFIT_PRODUCTION === '1';
  const root = process.env.HOMEFIT_ROOT || ROOT_DEFAULT;
  const pending = collectPending(root);
  const by = summarize(pending);
  const line = Object.entries(by).map(([k, n]) => `${n} ${k}`).join(', ') || 'aucun';
  const report = collectReport(root);
  const sup = report.supervision;
  const supervisionLine = `Supervision professionnelle (non bloquante) : santé ${sup.health.done} faite(s) / ${sup.health.pending} en attente, sport ${sup.sport.done} faite(s) / ${sup.sport.pending} en attente.`;
  const whoLine = `Validés : ${report.validated}/${report.total} (par le propriétaire : ${report.byRole.owner} ; par un professionnel : ${report.byRole.professional}).`;
  if (!pending.length) {
    console.log('Porte de sécurité : tous les éléments sont validés (qui, quand, rôle, référentiels).');
    console.log(whoLine);
    console.log(supervisionLine);
    if (report.byRole.owner > 0) console.log('Rappel : une validation du propriétaire est une décision de produit appuyée sur des référentiels, pas l\'avis d\'un professionnel.');
  } else if (production) {
    console.error(`PRODUCTION BLOQUÉE : validations en attente (${line}).`);
    console.error(whoLine);
    console.error('Voir docs/safety-policy-provisional.md (§4).');
    process.exit(1);
  } else {
    console.log(`Porte de sécurité (mode développement) : validations en attente (${line}). La production resterait BLOQUÉE.`);
    console.log(whoLine);
    console.log(supervisionLine);
  }
}
