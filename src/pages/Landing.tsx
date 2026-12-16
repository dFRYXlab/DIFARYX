import { useEffect, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity, ArrowRight, AudioWaveform, BookOpen, ChartNoAxesColumnIncreasing,
  ChevronRight, FileText, Folder, Layers, Link2, Orbit, SlidersHorizontal,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { usesServerAuthentication } from '../services/api/webSession';
import { resolvePublicDemoUrl } from '../utils/publicDemoLink';
import '../components/landing/finalLanding.css';

const assets = '/landing-final';
const previewRoute = '/dashboard?mode=demo';
const repository = 'https://github.com/dFRYXlab/DIFARYX';
const sectionLinks = [['Overview', '#overview'], ['Problem', '#problem'], ['Features', '#features']];
const techniques = [
  { title: 'XRD', icon: ChartNoAxesColumnIncreasing },
  { title: 'XPS', icon: Activity },
  { title: 'FTIR', icon: AudioWaveform },
  { title: 'Raman', icon: Activity },
];

const problems = [
  {
    name: 'Fragmentation', title: 'One sample. Too many tools.', percent: '25%',
    copy: 'Researchers often use multiple disconnected tools to analyze one sample across several techniques and tasks.',
    figure: 'fragmentation', alt: 'Separate windows for XRD, XPS, FTIR, Raman, plotting, and notes.',
  },
  {
    name: 'File Compatibility', title: 'Different instruments. Different formats.', percent: '28%',
    copy: 'Researchers want to work with multiple file formats and spend less time converting files from different instruments.',
    figure: 'file-compatibility', alt: 'Instrument exports in several formats converge on a conversion step.',
  },
  {
    name: 'Time & Effort', title: 'More processing. Less research.', percent: '50%',
    copy: 'Repeated preparation, processing, and manual cleanup take time away from research.',
    figure: 'time-effort', alt: 'Several samples repeat the same sequence of import, baseline correction, cleanup, and export.',
  },
  {
    name: 'Cross-technique', title: 'Different techniques. Disconnected evidence.', percent: '33%',
    copy: 'Researchers want to compare results across characterization techniques in one connected view.',
    figure: 'cross-technique', alt: 'Four windows hold separate spectra for the same sample, with a broken link between them.',
  },
];

const features = [
  {
    name: 'Projects', icon: Folder, title: 'Organize your research from data to results.',
    copy: 'Browse prepared projects, samples, and datasets in one place.',
    views: [{ name: 'Projects Dashboard', file: 'projects' }],
  },
  {
    name: 'Workspace', icon: Activity, title: 'Compare four characterization techniques.',
    copy: 'Explore the Hybrid Analysis Launcher and prepared XRD, XPS, FTIR, and Raman examples.',
    views: [
      { name: 'Launcher', file: 'launcher', caption: 'Hybrid Analysis Launcher' },
      ...techniques.map(({ title }) => ({ name: title, file: title.toLowerCase(), caption: `${title} Workspace` })),
    ],
  },
  {
    name: 'Fusion', icon: Orbit, title: 'Connect evidence across techniques.',
    copy: 'See how the prepared example brings findings from different techniques into one view for comparison.',
    views: [{ name: 'Cross-Technique Fusion', file: 'fusion' }],
  },
  {
    name: 'Notebook', icon: BookOpen, title: 'Keep your research connected.',
    copy: 'Follow a prepared experiment through its objective, inputs, and observations in Notebook Lab.',
    views: [{ name: 'Notebook Lab', file: 'notebook' }, { name: 'Experiment Inputs', file: 'experiment-inputs' }],
  },
  {
    name: 'Outputs', icon: FileText, title: 'From analysis to scientific output.',
    copy: 'Review example experiment outputs and see how they appear in a report draft.',
    views: [{ name: 'Experiment Outputs', file: 'experiment-outputs' }, { name: 'Report Draft', file: 'report-draft' }],
  },
];

const principles = [
  { name: 'Transparent workflows', icon: Layers, copy: 'Make methods, parameters, and outputs visible for review.' },
  { name: 'Evidence-linked research', icon: Link2, copy: 'Keep data, processing, and observations connected in one workflow.' },
  { name: 'Researcher control', icon: SlidersHorizontal, copy: 'Keep interpretation and scientific decisions in researchers’ hands.' },
];

function PreviewLink({ appearance = 'primary' }: { appearance?: 'primary' | 'outline' | 'text' }) {
  const { status, signIn } = useAuth();
  const server = usesServerAuthentication();
  const publicDemoUrl = server ? resolvePublicDemoUrl() : null;
  const className = appearance === 'text' ? undefined : `df-landing-button df-landing-button-${appearance}`;
  function startPreview() {
    if (!server && (status === 'unauthenticated' || status === 'error')) {
      signIn({ name: 'Researcher', email: 'user@difaryx.local', organization: 'DIFARYX Lab', provider: 'guest' });
    }
  }

  if (publicDemoUrl) {
    return (
      <a className={className} href={publicDemoUrl} rel="noreferrer">
        {appearance === 'primary' ? 'Try Interactive Preview' : 'Try Preview'}
        {appearance === 'primary' && <ArrowRight size={18} aria-hidden="true" />}
      </a>
    );
  }

  if (server) {
    const signedIn = status === 'authenticated';
    const label = signedIn
      ? (appearance === 'primary' ? 'Open Workspace' : 'Workspace')
      : (appearance === 'primary' ? 'Sign in to Workspace' : 'Sign in');
    return (
      <Link className={className} to={signedIn ? '/dashboard' : '/signin'}>
        {label}
        {appearance === 'primary' && <ArrowRight size={18} aria-hidden="true" />}
      </Link>
    );
  }

  return (
    <Link className={className} to={previewRoute} onClick={startPreview}>
      {appearance === 'primary' ? 'Try Interactive Preview' : 'Try Preview'}
      {appearance === 'primary' && <ArrowRight size={18} aria-hidden="true" />}
    </Link>
  );
}

type TabsProps = {
  id: string;
  label: string;
  names: string[];
  active: number;
  select: (index: number) => void;
  className: string;
  verticalOnDesktop?: boolean;
  renderIcon?: (index: number) => ReactNode;
};

function Tabs({ id, label, names, active, select, className, verticalOnDesktop, renderIcon }: TabsProps) {
  const [vertical, setVertical] = useState(false);
  useEffect(() => {
    if (!verticalOnDesktop) return;
    const desktop = window.matchMedia('(min-width: 761px)');
    const updateOrientation = () => setVertical(desktop.matches);
    updateOrientation();
    desktop.addEventListener('change', updateOrientation);
    return () => desktop.removeEventListener('change', updateOrientation);
  }, [verticalOnDesktop]);

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const previous = vertical ? 'ArrowUp' : 'ArrowLeft';
    const next = vertical ? 'ArrowDown' : 'ArrowRight';
    let destination: number;
    switch (event.key) {
      case previous: destination = (index + names.length - 1) % names.length; break;
      case next: destination = (index + 1) % names.length; break;
      case 'Home': destination = 0; break;
      case 'End': destination = names.length - 1; break;
      default: return;
    }
    event.preventDefault();
    select(destination);
    event.currentTarget.parentElement?.querySelectorAll('button')[destination]?.focus();
  }

  return (
    <div className={className} role="tablist" aria-label={label} aria-orientation={vertical ? 'vertical' : 'horizontal'}>
      {names.map((name, index) => (
        <button
          type="button" key={name} role="tab" id={`${id}-tab-${index}`}
          aria-selected={index === active} aria-controls={`${id}-panel-${index}`}
          tabIndex={index === active ? 0 : -1}
          onClick={() => select(index)} onKeyDown={event => onKeyDown(event, index)}
        >
          {renderIcon?.(index)}<span>{name}</span>
        </button>
      ))}
    </div>
  );
}

function TabPanel({ group, index, active, children }: { group: string; index: number; active: number; children: ReactNode }) {
  return (
    <div role="tabpanel" id={`${group}-panel-${index}`} aria-labelledby={`${group}-tab-${index}`} hidden={index !== active} tabIndex={0}>
      {children}
    </div>
  );
}

function ProductImage({ file, alt, eager = false }: { file: string; alt: string; eager?: boolean }) {
  return (
    <img
      src={`${assets}/${file}.webp`} alt={alt} width={1920} height={1080}
      loading={eager ? 'eager' : 'lazy'} fetchPriority={eager ? 'high' : undefined}
    />
  );
}

function Hero() {
  return (
    <section className="df-landing-hero df-landing-shell" id="overview" aria-labelledby="df-landing-title">
      <div className="df-landing-hero-copy">
        <h1 id="df-landing-title">End-to-End Scientific Intelligence Workflow Platform.</h1>
        <p>One workspace for materials characterization, connected evidence, and research reporting.</p>
        <ul className="df-landing-techniques" aria-label="Characterization techniques">
          {techniques.map(({ title, icon: Icon }) => (
            <li key={title}><Icon size={28} aria-hidden="true" /><span>{title}</span></li>
          ))}
        </ul>
        <div className="df-landing-actions">
          <PreviewLink />
          <a className="df-landing-button df-landing-button-outline" href="#features">Explore the Workflow</a>
        </div>
      </div>
      <figure className="df-landing-hero-figure">
        <div className="df-landing-screen">
          <ProductImage file="xrd" alt="DIFARYX XRD Workspace with a prepared diffraction example and analysis panels" eager />
        </div>
        <figcaption>Actual XRD Workspace · Prepared example</figcaption>
      </figure>
    </section>
  );
}

function ProblemSection() {
  const [active, select] = useState(0);
  return (
    <section className="df-landing-section df-landing-problem" id="problem" aria-labelledby="df-landing-problem-title">
      <div className="df-landing-shell">
        <div className="df-landing-section-heading">
          <h2 id="df-landing-problem-title">
            Science is complex.
            <span className="df-landing-problem-headline-line">The workflow shouldn’t be.</span>
          </h2>
        </div>
        <div className="df-landing-problem-grid">
          <Tabs id="df-problem" label="Research pain points" names={problems.map(({ name }) => name)} active={active} select={select} className="df-landing-problem-tabs" verticalOnDesktop />
          <div className="df-landing-problem-panels">
            {problems.map(({ title, percent, copy, figure, alt }, index) => (
              <TabPanel key={figure} group="df-problem" index={index} active={active}>
                <h3>{title}</h3>
                <div className="df-landing-problem-content">
                  <div>
                    <p className="df-landing-stat">{percent}</p>
                    <p>{copy}</p>
                    <p className="df-landing-source">Source for this figure: dFRYX lab exploratory market research, 2026.</p>
                  </div>
                  <figure className="df-landing-problem-art">
                    {index === active && <img src={`${assets}/${figure}.webp`} alt={alt} loading="lazy" />}
                    <figcaption>Illustrative workflow</figcaption>
                  </figure>
                </div>
              </TabPanel>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

function FeatureContent({ feature }: { feature: typeof features[number] }) {
  const [active, select] = useState(0);
  const { name, title, copy, views, icon: Icon } = feature;
  return (
    <div className="df-landing-feature-content">
      <div className="df-landing-feature-copy">
        <p className="df-landing-feature-name"><span className="df-landing-icon"><Icon aria-hidden="true" /></span>{name}</p>
        <h3>{title}</h3>
        <p>{copy}</p>
      </div>
      <div className="df-landing-feature-visual">
        <div className="df-landing-view-controls">
          {views.length > 1 && (
            <Tabs id="df-view" label={`${name} views`} names={views.map(view => view.name)} active={active} select={select} className="df-landing-view-tabs" />
          )}
        </div>
        {views.map((view, index) => {
          const caption = 'caption' in view ? view.caption : view.name;
          const figure = (
            <figure>
              <div className="df-landing-screen">
                {index === active && <ProductImage file={view.file} alt={`DIFARYX ${caption} showing a prepared example`} />}
              </div>
              <figcaption>{caption} · Prepared example</figcaption>
            </figure>
          );
          return views.length > 1
            ? <TabPanel key={view.file} group="df-view" index={index} active={active}>{figure}</TabPanel>
            : <div key={view.file}>{figure}</div>;
        })}
      </div>
    </div>
  );
}

function FeatureSection() {
  const [active, select] = useState(0);
  return (
    <section className="df-landing-section df-landing-features" id="features" aria-labelledby="df-landing-feature-title">
      <div className="df-landing-shell">
        <div className="df-landing-section-heading">
          <h2 id="df-landing-feature-title">One workspace. Connected science.</h2>
          <p>From experimental data to scientific understanding.</p>
        </div>
        <Tabs id="df-feature" label="DIFARYX features" names={features.map(({ name }) => name)} active={active} select={select} className="df-landing-feature-tabs"
          renderIcon={index => {
            const Icon = features[index].icon;
            return <Icon size={23} aria-hidden="true" />;
          }}
        />
        {features.map((feature, index) => (
          <TabPanel key={feature.name} group="df-feature" index={index} active={active}>
            {index === active && <FeatureContent feature={feature} />}
          </TabPanel>
        ))}
      </div>
    </section>
  );
}

function ClosingSections() {
  const server = usesServerAuthentication();
  const publicDemoUrl = server ? resolvePublicDemoUrl() : null;
  const demoAvailable = !server || Boolean(publicDemoUrl);
  return (
    <>
      <section className="df-landing-section df-landing-principles" aria-labelledby="df-landing-principles-title">
        <div className="df-landing-shell">
          <div className="df-landing-section-heading">
            <h2 id="df-landing-principles-title">Your science. Your control.</h2>
            <p>Three design principles for transparent scientific research.</p>
          </div>
          <div className="df-landing-principles-grid">
            {principles.map(({ name, icon: Icon, copy }) => (
              <article key={name}>
                <span className="df-landing-icon"><Icon aria-hidden="true" /></span>
                <h3>{name}</h3>
                <p>{copy}</p>
              </article>
            ))}
          </div>
        </div>
      </section>
      <section className="df-landing-section" aria-labelledby="df-landing-vision-title">
        <div className="df-landing-shell df-landing-vision">
          <div>
            <h2 id="df-landing-vision-title">Building the foundation for connected science.</h2>
            <p>DIFARYX begins with materials characterization. Our long-term vision is to connect scientific techniques, workflows, evidence, and research outputs.</p>
          </div>
          <img src={`${assets}/difaryx-mark.webp`} alt="DIFARYX" width={247} height={219} loading="lazy" />
        </div>
      </section>
      <section className="df-landing-section df-landing-research" aria-labelledby="df-landing-research-title">
        <div className="df-landing-shell">
          <div className="df-landing-section-heading">
            <h2 id="df-landing-research-title">Help shape the future of scientific workflows.</h2>
            <p>{demoAvailable
              ? 'Explore a read-only Demo Showcase with prepared examples and illustrative data.'
              : 'Sign in to the authenticated research workspace. The read-only Demo Showcase is available in a separately configured deployment.'}</p>
          </div>
          <PreviewLink />
          <div className="df-landing-workflow" aria-label="Workflow overview">
            <img src={`${assets}/difaryx-lockup.webp`} alt="DIFARYX" width={811} height={219} loading="lazy" />
            <ol>
              <li><Folder aria-hidden="true" /> Data</li>
              <li><ChevronRight className="df-landing-workflow-arrow" aria-hidden="true" /><Layers aria-hidden="true" /> Analysis</li>
              <li><ChevronRight className="df-landing-workflow-arrow" aria-hidden="true" /><ChartNoAxesColumnIncreasing aria-hidden="true" /> Results</li>
            </ol>
          </div>
          <p className="df-landing-status">{demoAvailable
            ? 'DIFARYX is under active development. Scientific validation has not yet been established. The current accessible product experience is Demo Mode.'
            : 'DIFARYX is under active development. Scientific validation has not yet been established. Demo Mode is available in a separately configured deployment.'}</p>
        </div>
      </section>
    </>
  );
}

function BrandLink() {
  return <a className="df-landing-brand" href="#overview"><img src={`${assets}/difaryx-lockup.webp`} alt="DIFARYX overview" width={811} height={219} /></a>;
}

export default function Landing() {
  return (
    <div className="df-landing">
      <header className="df-landing-header">
        <div className="df-landing-shell df-landing-header-inner">
          <BrandLink />
          <nav aria-label="Main navigation">
            {sectionLinks.map(([name, href]) => <a key={href} href={href}>{name}</a>)}
          </nav>
          <PreviewLink appearance="outline" />
        </div>
      </header>
      <main>
        <Hero />
        <ProblemSection />
        <FeatureSection />
        <ClosingSections />
      </main>
      <footer className="df-landing-footer">
        <div className="df-landing-shell df-landing-footer-inner">
          <BrandLink />
          <nav aria-label="Footer navigation">
            {sectionLinks.map(([name, href]) => <a key={href} href={href}>{name}</a>)}
            <PreviewLink appearance="text" />
            <a href={repository}>GitHub</a>
          </nav>
        </div>
      </footer>
    </div>
  );
}
