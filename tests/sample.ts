import type { DocSpec } from '../src/shared/types';
export const logo = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mNk+M9Qz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC';
export const exam: any = {
  kind: 'myp', lang: 'fr', title: 'Suites, fonctions et géométrie', subtitle: 'Évaluation sommative du deuxième trimestre', subject: 'Mathématiques', level: 'MYP 4', duration: '90 minutes', date: '15 janvier 2027', school: 'Collège international des Palmiers', author: 'Mme Martin', totalMarks: 32,
  instructions: ['Répondez à **toutes** les questions sur le sujet.', 'La calculatrice est autorisée. Justifiez chaque résultat.', 'Les unités doivent figurer dans vos réponses.'],
  sections: [
    { id: 'a', title: 'Connaissances et compréhension', criterion: 'A', blocks: [
      { type: 'question', text: 'Résolvez dans $\\mathbb{R}$ les équations suivantes.', parts: [
        { text: '$x^2 - 5x + 6 = 0$', marks: 4, lines: 5, answer: 'On calcule $\\Delta = b^2 - 4ac = 25 - 24 = 1$, donc $x = \\dfrac{5 \\pm 1}{2}$, soit $x = 2$ ou $x = 3$.', marking: '2 points pour le discriminant, 2 points pour les solutions.', checks: [{ expr: '5^2-4*1*6', expected: '1' }, { expr: '(5+1)/2', expected: '3' }] },
        { text: '$\\sqrt{2x + 1} = 3$', marks: 4, lines: 4, answer: 'On élève au carré : $2x + 1 = 9$, d’où $x = 4$.', checks: [{ expr: 'sqrt(2*4+1)', expected: '3' }] }] },
      { type: 'callout', style: 'info', text: 'Rappel : pour une équation $ax^2+bx+c=0$, les solutions réelles existent si $\\Delta \\ge 0$.' }] },
    { id: 'b', title: 'Recherche de modèles', criterion: 'B', blocks: [
      { type: 'text', text: 'On empile des carrés pour former des escaliers. Le tableau donne le nombre $C_n$ de carrés pour les premières étapes.' },
      { type: 'table', caption: 'Nombre de carrés par étape', headers: ['Étape $n$', '1', '2', '3', '4'], rows: [['Carrés $C_n$', '1', '3', '6', '10']] },
      { type: 'question', text: 'Conjecturez une expression de $C_n$ en fonction de $n$, puis vérifiez-la pour $n = 5$.', marks: 8, lines: 7, answer: 'La somme des $n$ premiers entiers donne :\n\n$$C_n = \\sum_{k=1}^{n} k = \\frac{n(n+1)}{2}$$\n\nPour $n = 5$, on trouve $C_5 = 15$.', checks: [{ expr: '5*(5+1)/2', expected: '15' }] }] },
    { id: 'c', title: 'Communication', criterion: 'C', blocks: [
      { type: 'diagram', caption: 'Courbes de $f$ et de $g$', diagram: { type: 'plot', functions: [{ expr: 'x^2 - 5x + 6', label: 'f' }, { expr: '0.5x + 1', label: 'g' }], points: [{ x: 2, y: 0, label: 'A' }, { x: 3, y: 0, label: 'B' }], xRange: [-1, 6], yRange: [-2, 8] } },
      { type: 'question', text: 'Décrivez les variations de $f$ et interprétez les points A et B.', marks: 8, lines: 6, answer: 'La fonction décroît jusqu’à $x = 2{,}5$, puis croît. A et B sont les zéros de $f$.', checks: [{ expr: '5/2', expected: '2,5' }] }] },
    { id: 'd', title: 'Application dans un contexte réel', criterion: 'D', blocks: [
      { type: 'diagram', caption: 'Échelle contre un mur', width: 62, diagram: { type: 'geometry', points: { A: [0, 0], B: [3, 0], C: [0, 4] }, polygons: [['A', 'B', 'C']], segments: [['A', 'B', '3 m'], ['A', 'C', '4 m'], ['B', 'C', 'x']], rightAngles: [['B', 'A', 'C']] } },
      { type: 'question', text: 'Une échelle est posée contre un mur. Calculez sa longueur $x$, puis l’angle qu’elle forme avec le sol.', marks: 8, lines: 6, answer: '$x = \\sqrt{3^2 + 4^2} = 5$ m et $\\tan \\hat{B} = \\dfrac{4}{3}$, donc $\\hat{B} \\approx 53{,}1°$.', checks: [{ expr: 'sqrt(3^2+4^2)', expected: '5' }, { expr: 'atan(4/3)*180/pi', expected: '53.1', tolerance: 0.05 }] }] },
  ],
} satisfies Partial<DocSpec> as any;
