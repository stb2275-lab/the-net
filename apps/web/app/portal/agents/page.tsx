import { portalContext } from '@/lib/portal';
import { Title } from '@/components/portal/Title';
import { ModuleStatus } from '@/components/Bits';
import { Icon } from '@/components/Icon';

const AGENTS = [
  ['Membership Concierge', 'Answers questions about joining, dues and benefits.'],
  ['Referral Matchmaker', 'Suggests members who fit a referral you need.'],
  ['Spotlight Producer', 'Helps prepare your interview and story page.'],
  ['Social Media Manager', 'Drafts posts and campaign copy for your approval.'],
  ['Event Coordinator', 'Plans events, invites and reminders.'],
  ['CRM Assistant', 'Keeps contacts, tasks and follow-ups current.'],
  ['Storefront Advisor', 'Improves listings, pricing display and photos.'],
  ['Grant Agent', 'Finds and prepares grant applications from official sources.'],
  ['Bid and Contract Scout', 'Watches public bid notices for your industry.'],
  ['Growth Advisor', 'Reads your verified numbers and suggests next steps.'],
  ['Community Guide', 'Points you to courses, discussions and members.'],
  ['Supervisory Validator', 'Checks every agent answer before you see it.'],
];

export default async function Agents() {
  await portalContext('/portal/agents');
  return (
    <>
      <Title sub="Twelve assistants, each with its own chat. Every answer is checked by the Supervisory Validator.">AI Agents</Title>
      <ModuleStatus name="AI service" detail="The AI provider is not switched on in free development mode. Agents open for chat once an administrator approves the provider account. Nothing is simulated." />
      <div className="grid g3">
        {AGENTS.map(([n, d]) => (
          <div key={n} className="card"><div className="ico"><Icon name="ai" /></div><h3>{n}</h3><p className="muted" style={{ margin: 0 }}>{d}</p></div>
        ))}
      </div>
    </>
  );
}
