/** Faux service d'IA seul, pour essayer l'application installée. */
import { demoBrain } from './demo';
import { mockLlm } from './mock-llm';
void mockLlm(demoBrain, Number(process.env.PORT ?? 4701)).then(m => console.log(m.url));
