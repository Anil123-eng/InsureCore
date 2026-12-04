'use client';

import Link from 'next/link';
import { useState } from 'react';

const features = [
  {
    icon: '🛡️',
    title: 'Instant Quotes',
    desc: 'AI-powered pricing engine delivers accurate quotes in seconds, not days. Compare coverage options side-by-side.'
  },
  {
    icon: '📋',
    title: 'Digital Policy Management',
    desc: 'Issue, endorse, and renew policies entirely online. No paperwork, no delays — everything in one dashboard.'
  },
  {
    icon: '⚡',
    title: 'Lightning Claims',
    desc: 'Submit claims with evidence in minutes. Automated completeness checks and transparent status tracking.'
  },
  {
    icon: '🔐',
    title: 'Bank-Grade Security',
    desc: 'End-to-end encryption, PII masking, RBAC, and immutable audit trails. Your data stays yours.'
  },
  {
    icon: '🤝',
    title: 'Multi-Role Collaboration',
    desc: 'Agents, underwriters, claims officers, and finance teams work seamlessly with role-based access.'
  },
  {
    icon: '📊',
    title: 'Real-Time Analytics',
    desc: 'Portfolio health, claims trends, fraud detection, and risk insights — powered by our analytics engine.'
  },
];

const benefits = [
  { label: 'Paperless Onboarding', value: '100% digital' },
  { label: 'Claim Settlement', value: '98.5% ratio' },
  { label: 'Customer Satisfaction', value: '4.8/5 stars' },
  { label: 'Uptime Guarantee', value: '99.9% SLA' },
];

const plans = [
  {
    name: 'Motor Standard',
    price: '₹116',
    period: '/month',
    cover: 'Third-party liability + own damage',
    features: ['24×7 Roadside Assistance', 'Cashless Garage Network', 'Zero Depreciation Add-on', 'Personal Accident Cover'],
    popular: true,
    cta: 'Get Quote',
  },
  {
    name: 'Home Secure',
    price: '₹208',
    period: '/month',
    cover: 'Structure + contents + valuables',
    features: ['Fire & Natural Calamities', 'Burglary & Theft', 'Electronic Equipment', 'Alternative Accommodation'],
    popular: false,
    cta: 'Get Quote',
  },
  {
    name: 'Health Plus',
    price: '₹342',
    period: '/month',
    cover: 'Individual + family floater options',
    features: ['Pre/Post Hospitalization', 'Daycare Procedures', 'Maternity Benefits', 'Wellness Rewards'],
    popular: false,
    cta: 'Get Quote',
  },
];

const insuranceCategories = [
  {
    name: 'Health Insurance',
    icon: '🏥',
    description: 'Comprehensive medical coverage for individuals and families',
    plans: ['Individual Health', 'Family Floater', 'Senior Citizen', 'Critical Illness'],
    startingPrice: '₹342/mo',
    cta: 'View Plans',
  },
  {
    name: 'Life Insurance',
    icon: '👨‍👩‍👧‍👦',
    description: 'Financial protection for your loved ones',
    plans: ['Whole Life', 'Endowment', 'Money Back', 'ULIP'],
    startingPrice: '₹458/mo',
    cta: 'View Plans',
  },
  {
    name: 'Term Insurance',
    icon: '📋',
    description: 'Pure protection at affordable premiums',
    plans: ['Level Term', 'Decreasing Term', 'Return of Premium', 'Joint Term'],
    startingPrice: '₹292/mo',
    cta: 'View Plans',
  },
  {
    name: 'Vehicle Insurance',
    icon: '🚗',
    description: 'Complete coverage for cars, bikes, and commercial vehicles',
    plans: ['Comprehensive', 'Third-Party', 'Own Damage', 'Zero Depreciation'],
    startingPrice: '₹116/mo',
    cta: 'View Plans',
  },
  {
    name: 'Travel Insurance',
    icon: '✈️',
    description: 'Peace of mind for domestic and international trips',
    plans: ['Single Trip', 'Multi-Trip', 'Student Travel', 'Senior Travel'],
    startingPrice: '₹83/mo',
    cta: 'View Plans',
  },
  {
    name: 'Home Insurance',
    icon: '🏠',
    description: 'Protect your home and belongings against unforeseen events',
    plans: ['Structure Only', 'Contents Only', 'Comprehensive', 'Tenant Insurance'],
    startingPrice: '₹208/mo',
    cta: 'View Plans',
  },
];

const testimonials = [
  {
    quote: 'InsureCore transformed how we handle policies. What used to take weeks now takes minutes. The claims workflow is a game-changer.',
    author: 'Priya Sharma',
    role: 'Senior Underwriter, Metro Insurance',
  },
  {
    quote: 'Finally, a platform that thinks like an insurer. The audit trail gives us complete regulatory confidence.',
    author: 'Rajesh Kumar',
    role: 'Compliance Head, Guardian General',
  },
  {
    quote: 'Our agents love the quote engine. Customers get instant prices, and we close deals faster than ever.',
    author: 'Anita Desai',
    role: 'Distribution Lead, SecureLife',
  },
];

export default function HomePage() {
  const [scrollY, setScrollY] = useState(0);

  return (
    <>
      <header className={`header ${scrollY > 20 ? 'scrolled' : ''}`}>
        <nav className="nav container">
          <Link href="/" className="logo" aria-label="InsureCore Home">
            <span className="logo-icon">🛡️</span>
            <span className="logo-text">InsureCore</span>
          </Link>
          <div className="nav-links">
            <Link href="#features" className="nav-link">Features</Link>
            <Link href="#pricing" className="nav-link">Pricing</Link>
            <Link href="#testimonials" className="nav-link">Testimonials</Link>
            <Link href="/login" className="btn ghost">Sign In</Link>
            <Link href="/register" className="btn primary">Get Started Free</Link>
          </div>
        </nav>
      </header>

      <main>
        <section className="hero" aria-labelledby="hero-title">
          <div className="container hero-grid">
            <div className="hero-content">
              <span className="hero-badge">🚀 Launching Soon — Early Access Open</span>
              <h1 id="hero-title" className="hero-title">
                Insurance Operations, <span className="highlight">Reimagined</span>
              </h1>
              <p className="hero-subtitle">
                The digital platform for modern insurers. Quote, underwrite, manage policies, and settle claims —
                all in one secure, auditable workflow. Starting at just <strong>₹116/month</strong>.
              </p>
              <div className="hero-cta">
                <Link href="/register" className="btn primary btn-lg">
                  Start Free Trial
                  <span className="btn-arrow">→</span>
                </Link>
                <Link href="/login" className="btn secondary btn-lg">Watch Demo</Link>
              </div>
              <div className="hero-trust">
                <div className="trust-item">
                  <span className="trust-number">500+</span>
                  <span className="trust-label">Policies Issued</span>
                </div>
                <div className="trust-item">
                  <span className="trust-number">98.5%</span>
                  <span className="trust-label">Claim Settlement</span>
                </div>
                <div className="trust-item">
                  <span className="trust-number">24×7</span>
                  <span className="trust-label">Support</span>
                </div>
                <div className="trust-item">
                  <span className="trust-number">SOC 2</span>
                  <span className="trust-label">Certified</span>
                </div>
              </div>
            </div>
            <div className="hero-visual" aria-hidden="true">
              <div className="dashboard-preview">
                <div className="preview-header">
                  <div className="preview-dots"><span></span><span></span><span></span></div>
                  <span className="preview-title">InsureCore Dashboard</span>
                </div>
                <div className="preview-content">
                  <div className="preview-stats">
                    <div className="stat"><span className="stat-value">1,247</span><span className="stat-label">Active Policies</span></div>
                    <div className="stat"><span className="stat-value">₹2.4Cr</span><span className="stat-label">GWP This Month</span></div>
                    <div className="stat"><span className="stat-value">23</span><span className="stat-label">Pending Claims</span></div>
                    <div className="stat"><span className="stat-value">98.5%</span><span className="stat-label">Settlement Ratio</span></div>
                  </div>
                  <div className="preview-chart" aria-label="Claims trend chart">
                    <svg viewBox="0 0 300 150" className="chart-svg">
                      <defs>
                        <linearGradient id="gradient" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#0ea5a4" stopOpacity="0.3" />
                          <stop offset="100%" stopColor="#0ea5a4" stopOpacity="0" />
                        </linearGradient>
                      </defs>
                      <path d="M20,120 L50,90 L80,100 L110,70 L140,80 L170,50 L200,60 L230,35 L260,40 L290,25" stroke="#0ea5a4" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round"/>
                      <path d="M20,120 L50,90 L80,100 L110,70 L140,80 L170,50 L200,60 L230,35 L260,40 L290,25 L290,150 L20,150 Z" fill="url(#gradient)"/>
                    </svg>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section id="features" className="features" aria-labelledby="features-title">
          <div className="container">
            <header className="section-header">
              <h2 id="features-title" className="section-title">Everything You Need to Run Insurance</h2>
              <p className="section-subtitle">Built for insurers, by insurers. Every feature solves a real operational pain point.</p>
            </header>
            <div className="features-grid">
              {features.map((feature, i) => (
                <article key={feature.title} className="feature-card" style={{ animationDelay: `${i * 100}ms` }}>
                  <div className="feature-icon">{feature.icon}</div>
                  <h3 className="feature-title">{feature.title}</h3>
                  <p className="feature-desc">{feature.desc}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="benefits" aria-labelledby="benefits-title">
          <div className="container">
            <header className="section-header">
              <h2 id="benefits-title" className="section-title">Trusted by Leading Insurers</h2>
              <p className="section-subtitle">Numbers that speak louder than words.</p>
            </header>
            <div className="benefits-grid">
              {benefits.map((benefit) => (
                <div key={benefit.label} className="benefit-card">
                  <span className="benefit-value">{benefit.value}</span>
                  <span className="benefit-label">{benefit.label}</span>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section id="pricing" className="pricing" aria-labelledby="pricing-title">
          <div className="container">
            <header className="section-header">
              <h2 id="pricing-title" className="section-title">Simple, Transparent Pricing</h2>
              <p className="section-subtitle">Start small, scale fast. No hidden fees. All plans include full platform access.</p>
            </header>
            <div className="pricing-grid">
              {plans.map((plan) => (
                <article key={plan.name} className={`pricing-card ${plan.popular ? 'popular' : ''}`}>
                  {plan.popular && <span className="popular-badge">Most Popular</span>}
                  <div className="pricing-header">
                    <h3 className="plan-name">{plan.name}</h3>
                    <div className="plan-price">
                      <span className="price-amount">{plan.price}</span>
                      <span className="price-period">{plan.period}</span>
                    </div>
                    <p className="plan-cover">{plan.cover}</p>
                  </div>
                  <ul className="plan-features">
                    {plan.features.map((feature) => (
                      <li key={feature}><span className="check">✓</span> {feature}</li>
                    ))}
                  </ul>
                  <Link href="/register" className={`btn ${plan.popular ? 'primary' : 'outline'} btn-block`}>
                    {plan.cta}
                  </Link>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section id="insurance-categories" className="insurance-categories" aria-labelledby="insurance-title">
          <div className="container">
            <header className="section-header">
              <h2 id="insurance-title" className="section-title">Explore Insurance Plans</h2>
              <p className="section-subtitle">Browse our insurance categories to find the right coverage for your needs. All prices shown are illustrative demo estimates — not real insurance quotes.</p>
            </header>
            <div className="categories-grid">
              {insuranceCategories.map((category) => (
                <article key={category.name} className="category-card">
                  <div className="category-icon">{category.icon}</div>
                  <h3 className="category-title">{category.name}</h3>
                  <p className="category-desc">{category.description}</p>
                  <div className="category-plans">
                    {category.plans.map((plan) => (
                      <span key={plan} className="plan-tag">{plan}</span>
                    ))}
                  </div>
                  <div className="category-footer">
                    <span className="category-price">Starting at <strong>{category.startingPrice}</strong></span>
                    <Link href={`/products?category=${encodeURIComponent(category.name)}`} className="btn outline btn-sm">
                      {category.cta}
                    </Link>
                  </div>
                  <p className="category-disclaimer">* Illustrative demo estimates only</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section id="testimonials" className="testimonials" aria-labelledby="testimonials-title">
          <div className="container">
            <header className="section-header">
              <h2 id="testimonials-title" className="section-title">What Our Customers Say</h2>
              <p className="section-subtitle">Real feedback from insurance professionals who use InsureCore daily.</p>
            </header>
            <div className="testimonials-grid">
              {testimonials.map((t, i) => (
                <blockquote key={t.author} className="testimonial-card">
                  <p className="testimonial-quote">"{t.quote}"</p>
                  <footer className="testimonial-author">
                    <div className="author-avatar">{t.author.charAt(0)}</div>
                    <div>
                      <cite className="author-name">{t.author}</cite>
                      <span className="author-role">{t.role}</span>
                    </div>
                  </footer>
                </blockquote>
              ))}
            </div>
          </div>
        </section>

        <section className="cta-section" aria-labelledby="cta-title">
          <div className="container">
            <div className="cta-card">
              <h2 id="cta-title" className="cta-title">Ready to Transform Your Insurance Operations?</h2>
              <p className="cta-desc">Join 50+ insurers already using InsureCore. Start your 14-day free trial — no credit card required.</p>
              <div className="cta-actions">
                <Link href="/register" className="btn primary btn-lg">Start Free Trial</Link>
                <Link href="/login" className="btn outline btn-lg">Schedule a Demo</Link>
              </div>
              <p className="cta-note">By signing up, you agree to our <a href="/terms">Terms of Service</a> and <a href="/privacy">Privacy Policy</a>.</p>
            </div>
          </div>
        </section>
      </main>

      <footer className="footer" role="contentinfo">
        <div className="container">
          <div className="footer-grid">
            <div className="footer-brand">
              <Link href="/" className="logo" aria-label="InsureCore Home">
                <span className="logo-icon">🛡️</span>
                <span className="logo-text">InsureCore</span>
              </Link>
              <p className="footer-tagline">Digital insurance operations platform for modern insurers.</p>
              <div className="social-links">
                <a href="#" aria-label="Twitter"><svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M23 3a10.9 10.9 0 0 1-3.14 1.53 4.48 4.48 0 0 0-7.86 3v1A10.66 10.66 0 0 1 3 4s-4 9 5 13a11.64 11.64 0 0 1-7 2c9 5 20 0 20-11.5a4.5 4.5 0 0 0-.08-.83A7.72 7.72 0 0 0 23 3z"/></svg></a>
                <a href="#" aria-label="LinkedIn"><svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M16 8a6 6 0 0 1 6 6v7h-4v-7a2 2 0 0 0-2-2 2 2 0 0 0-2 2v7h-4v-7a6 6 0 0 1 6-6z"/><rect x="2" y="9" width="4" height="12"/><circle cx="4" cy="4" r="2"/></svg></a>
                <a href="#" aria-label="GitHub"><svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M12 0C5.374 0 0 5.373 0 12c0 5.302 3.438 9.8 8.207 11.387.599.111.793-.261.793-.577v-2.234c-3.338.726-4.033-1.416-4.033-1.416-.546-1.387-1.333-1.756-1.333-1.756-1.089-.745.083-.729.083-.729 1.205.084 1.839 1.237 1.839 1.237 1.07 1.834 2.807 1.304 3.492.997.107-.775.418-1.305.762-1.604-2.665-.305-5.467-1.334-5.467-5.931 0-1.311.469-2.381 1.236-3.221-.124-.303-.535-1.524.117-3.176 0 0 1.008-.322 3.301 1.23A11.509 11.509 0 0112 5.803c1.02.005 2.047.138 3.006.404 2.291-1.552 3.297-1.23 3.297-1.23.653 1.653.242 2.874.118 3.176.77.84 1.235 1.911 1.235 3.221 0 4.609-2.807 5.624-5.479 5.921.43.372.823 1.102.823 2.222v3.293c0 .319.192.694.801.576C20.566 21.797 24 17.3 24 12c0-6.627-5.373-12-12-12z"/></svg></a>
              </div>
            </div>
            <nav className="footer-nav" aria-label="Product">
              <h4>Product</h4>
              <ul>
                <li><Link href="#features">Features</Link></li>
                <li><Link href="#pricing">Pricing</Link></li>
                <li><Link href="/docs">API Docs</Link></li>
                <li><Link href="/changelog">Changelog</Link></li>
                <li><Link href="/roadmap">Roadmap</Link></li>
              </ul>
            </nav>
            <nav className="footer-nav" aria-label="Company">
              <h4>Company</h4>
              <ul>
                <li><Link href="/about">About Us</Link></li>
                <li><Link href="/careers">Careers</Link></li>
                <li><Link href="/blog">Blog</Link></li>
                <li><Link href="/press">Press</Link></li>
                <li><Link href="/contact">Contact</Link></li>
              </ul>
            </nav>
            <nav className="footer-nav" aria-label="Resources">
              <h4>Resources</h4>
              <ul>
                <li><Link href="/help">Help Center</Link></li>
                <li><Link href="/community">Community</Link></li>
                <li><Link href="/webinars">Webinars</Link></li>
                <li><Link href="/security">Security</Link></li>
                <li><Link href="/status">System Status</Link></li>
              </ul>
            </nav>
            <nav className="footer-nav" aria-label="Legal">
              <h4>Legal</h4>
              <ul>
                <li><Link href="/privacy">Privacy Policy</Link></li>
                <li><Link href="/terms">Terms of Service</Link></li>
                <li><Link href="/cookies">Cookie Policy</Link></li>
                <li><Link href="/compliance">Compliance</Link></li>
              </ul>
            </nav>
          </div>
          <div className="footer-bottom">
            <p>© {new Date().getFullYear()} InsureCore. All rights reserved.</p>
            <p className="footer-made">Built with care for the insurance industry.</p>
          </div>
        </div>
      </footer>

      <style jsx>{`
        :global(*) { box-sizing: border-box; }
        :global(html) { scroll-behavior: smooth; }
        :global(body) { margin: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; line-height: 1.6; color: #1a1a2e; background: #ffffff; }

        .container { width: 100%; max-width: 1200px; margin: 0 auto; padding: 0 24px; }

        /* Header */
        .header { position: fixed; top: 0; left: 0; right: 0; z-index: 100; background: rgba(255,255,255,0.9); backdrop-filter: blur(12px); border-bottom: 1px solid transparent; transition: all 0.3s ease; }
        .header.scrolled { border-color: #e8e8f0; box-shadow: 0 4px 24px rgba(0,0,0,0.06); }
        .nav { display: flex; align-items: center; justify-content: space-between; height: 72px; }
        .logo { display: flex; align-items: center; gap: 10px; text-decoration: none; color: #1a1a2e; font-weight: 700; font-size: 1.25rem; }
        .logo-icon { font-size: 1.5rem; }
        .nav-links { display: flex; align-items: center; gap: 16px; }
        .nav-link { color: #4a4a6a; text-decoration: none; font-weight: 500; font-size: 0.9rem; transition: color 0.2s; }
        .nav-link:hover { color: #0ea5a4; }

        /* Buttons */
        .btn { display: inline-flex; align-items: center; justify-content: center; gap: 8px; padding: 12px 24px; border-radius: 10px; font-weight: 600; font-size: 0.9rem; text-decoration: none; border: 2px solid transparent; cursor: pointer; transition: all 0.2s; white-space: nowrap; }
        .btn-primary { background: linear-gradient(135deg, #0ea5a4 0%, #0d9488 100%); color: white; border-color: #0ea5a4; }
        .btn-primary:hover { transform: translateY(-2px); box-shadow: 0 8px 24px rgba(14,165,164,0.4); }
        .btn-secondary { background: white; color: #0ea5a4; border-color: #0ea5a4; }
        .btn-secondary:hover { background: #f0fdfd; }
        .btn-outline { background: transparent; color: #0ea5a4; border-color: #0ea5a4; }
        .btn-outline:hover { background: #f0fdfd; }
        .btn-ghost { background: transparent; color: #4a4a6a; border-color: transparent; }
        .btn-ghost:hover { background: #f5f5f7; color: #0ea5a4; }
        .btn-lg { padding: 16px 32px; font-size: 1rem; }
        .btn-block { width: 100%; }
        .btn-arrow { transition: transform 0.2s; }
        .btn-primary:hover .btn-arrow { transform: translateX(4px); }

        /* Hero */
        .hero { padding: 140px 0 100px; background: linear-gradient(180deg, #fafafa 0%, #ffffff 100%); position: relative; overflow: hidden; }
        .hero::before { content: ''; position: absolute; top: -200px; right: -100px; width: 500px; height: 500px; background: radial-gradient(circle, rgba(14,165,164,0.08) 0%, transparent 70%); border-radius: 50%; pointer-events: none; }
        .hero-grid { display: grid; grid-template-columns: 1.2fr 1fr; gap: 60px; align-items: center; }
        .hero-badge { display: inline-block; padding: 8px 16px; background: #fff; border: 1px solid #0ea5a4; border-radius: 100px; font-size: 0.8rem; font-weight: 600; color: #0ea5a4; margin-bottom: 24px; animation: pulse 2s infinite; }
        @keyframes pulse { 0%, 100% { box-shadow: 0 0 0 0 rgba(14,165,164,0.3); } 50% { box-shadow: 0 0 0 8px rgba(14,165,164,0); } }
        .hero-title { font-size: clamp(2.5rem, 5vw, 3.5rem); font-weight: 800; line-height: 1.1; letter-spacing: -0.02em; color: #1a1a2e; margin: 0 0 20px; }
        .highlight { background: linear-gradient(135deg, #0ea5a4, #0d9488); -webkit-background-clip: text; -webkit-text-fill-color: transparent; background-clip: text; }
        .hero-subtitle { font-size: 1.2rem; color: #4a4a6a; line-height: 1.7; margin: 0 0 32px; max-width: 520px; }
        .hero-cta { display: flex; gap: 16px; flex-wrap: wrap; margin-bottom: 40px; }
        .hero-trust { display: flex; gap: 32px; flex-wrap: wrap; }
        .trust-item { text-align: center; }
        .trust-number { display: block; font-size: 1.5rem; font-weight: 800; color: #0ea5a4; line-height: 1.2; }
        .trust-label { font-size: 0.8rem; color: #6b6b8a; text-transform: uppercase; letter-spacing: 0.05em; }

        .dashboard-preview { background: #1a1a2e; border-radius: 16px; padding: 24px; box-shadow: 0 32px 64px rgba(0,0,0,0.3); border: 1px solid #2d2d4a; }
        .preview-header { display: flex; align-items: center; gap: 12px; margin-bottom: 24px; padding-bottom: 16px; border-bottom: 1px solid #2d2d4a; }
        .preview-dots { display: flex; gap: 6px; }
        .preview-dots span { width: 12px; height: 12px; border-radius: 50%; background: #3d3d5a; }
        .preview-dots span:first-child { background: #ff5f57; }
        .preview-dots span:nth-child(2) { background: #febc2e; }
        .preview-dots span:last-child { background: #28ca42; }
        .preview-title { color: #8b8ba8; font-size: 0.85rem; margin-left: auto; }
        .preview-stats { display: grid; grid-template-columns: repeat(2, 1fr); gap: 16px; margin-bottom: 24px; }
        .stat { background: #23233a; padding: 16px; border-radius: 10px; }
        .stat-value { display: block; font-size: 1.5rem; font-weight: 700; color: #fff; }
        .stat-label { font-size: 0.75rem; color: #8b8ba8; }
        .preview-chart { height: 120px; }
        .chart-svg { width: 100%; height: 100%; }

        /* Features */
        .features { padding: 100px 0; background: #ffffff; }
        .section-header { text-align: center; max-width: 700px; margin: 0 auto 60px; }
        .section-title { font-size: clamp(2rem, 4vw, 2.5rem); font-weight: 800; color: #1a1a2e; margin: 0 0 12px; letter-spacing: -0.01em; }
        .section-subtitle { font-size: 1.1rem; color: #6b6b8a; margin: 0; }
        .features-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 24px; }
        .feature-card { background: #fafafa; border: 1px solid #e8e8f0; border-radius: 16px; padding: 32px; transition: all 0.3s; animation: fadeUp 0.6s ease backwards; }
        @keyframes fadeUp { from { opacity: 0; transform: translateY(20px); } to { opacity: 1; transform: translateY(0); } }
        .feature-card:hover { transform: translateY(-4px); box-shadow: 0 20px 40px rgba(0,0,0,0.08); border-color: #0ea5a4; }
        .feature-icon { font-size: 2.5rem; margin-bottom: 16px; display: block; }
        .feature-title { font-size: 1.25rem; font-weight: 700; color: #1a1a2e; margin: 0 0 12px; }
        .feature-desc { color: #4a4a6a; line-height: 1.7; margin: 0; font-size: 0.95rem; }

        /* Benefits */
        .benefits { padding: 80px 0; background: linear-gradient(135deg, #0ea5a4 0%, #0d9488 100%); color: white; }
        .benefits-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 24px; }
        .benefit-card { text-align: center; padding: 32px 24px; background: rgba(255,255,255,0.1); border-radius: 16px; backdrop-filter: blur(10px); border: 1px solid rgba(255,255,255,0.2); transition: transform 0.3s; }
        .benefit-card:hover { transform: translateY(-4px); background: rgba(255,255,255,0.15); }
        .benefit-value { display: block; font-size: 2.5rem; font-weight: 800; line-height: 1.2; margin-bottom: 8px; }
        .benefit-label { font-size: 0.95rem; opacity: 0.9; }

        /* Pricing */
        .pricing { padding: 100px 0; background: #fafafa; }
        .pricing-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 24px; align-items: start; }
        .pricing-card { position: relative; background: white; border: 1px solid #e8e8f0; border-radius: 16px; padding: 32px; display: flex; flex-direction: column; transition: all 0.3s; }
        .pricing-card:hover { box-shadow: 0 20px 40px rgba(0,0,0,0.08); }
        .pricing-card.popular { border-color: #0ea5a4; box-shadow: 0 0 0 4px rgba(14,165,164,0.1); }
        .popular-badge { position: absolute; top: -12px; left: 50%; transform: translateX(-50%); background: linear-gradient(135deg, #0ea5a4, #0d9488); color: white; padding: 4px 16px; border-radius: 100px; font-size: 0.7rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; }
        .pricing-header { margin-bottom: 24px; }
        .plan-name { font-size: 1.25rem; font-weight: 700; color: #1a1a2e; margin: 0 0 8px; }
        .plan-price { display: flex; align-items: baseline; gap: 4px; margin-bottom: 8px; }
        .price-amount { font-size: 3rem; font-weight: 800; color: #1a1a2e; line-height: 1; }
        .price-period { color: #6b6b8a; font-size: 1rem; font-weight: 500; }
        .plan-cover { color: #6b6b8a; font-size: 0.9rem; margin: 0; }
        .plan-features { list-style: none; padding: 0; margin: 0 0 24px; flex: 1; }
        .plan-features li { display: flex; align-items: flex-start; gap: 10px; padding: 10px 0; color: #4a4a6a; font-size: 0.9rem; }
        .check { color: #0ea5a4; font-weight: 700; flex-shrink: 0; margin-top: 2px; }

        /* Testimonials */
        .testimonials { padding: 100px 0; background: #ffffff; }
        .testimonials-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 24px; }
        .testimonial-card { background: #fafafa; border: 1px solid #e8e8f0; border-radius: 16px; padding: 32px; position: relative; }
        .testimonial-card::before { content: '"'; position: absolute; top: 16px; left: 24px; font-size: 4rem; color: #0ea5a4; opacity: 0.15; font-family: Georgia, serif; line-height: 1; }
        .testimonial-quote { position: relative; font-size: 1rem; line-height: 1.7; color: #4a4a6a; margin: 0 0 24px; font-style: italic; }
        .testimonial-author { display: flex; align-items: center; gap: 12px; }
        .author-avatar { width: 44px; height: 44px; border-radius: 50%; background: linear-gradient(135deg, #0ea5a4, #0d9488); color: white; display: flex; align-items: center; justify-content: center; font-weight: 700; font-size: 1.1rem; }
        .author-name { display: block; font-weight: 600; color: #1a1a2e; font-style: normal; }
        .author-role { display: block; font-size: 0.8rem; color: #6b6b8a; margin-top: 2px; }

        /* CTA Section */
        .cta-section { padding: 100px 0; background: linear-gradient(135deg, #1a1a2e 0%, #0f1a2a 100%); color: white; }
        .cta-card { text-align: center; max-width: 700px; margin: 0 auto; }
        .cta-title { font-size: clamp(2rem, 4vw, 2.5rem); font-weight: 800; margin: 0 0 16px; letter-spacing: -0.01em; }
        .cta-desc { font-size: 1.1rem; opacity: 0.8; margin: 0 0 32px; line-height: 1.6; }
        .cta-actions { display: flex; gap: 16px; justify-content: center; flex-wrap: wrap; margin-bottom: 24px; }
        .cta-note { font-size: 0.8rem; opacity: 0.6; margin: 0; }
        .cta-note a { color: #0ea5a4; text-decoration: underline; }

        /* Insurance Categories */
        .insurance-categories { padding: 100px 0; background: #ffffff; }
        .categories-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 24px; }
        .category-card { background: #fafafa; border: 1px solid #e8e8f0; border-radius: 16px; padding: 32px; display: flex; flex-direction: column; transition: all 0.3s; }
        .category-card:hover { transform: translateY(-4px); box-shadow: 0 20px 40px rgba(0,0,0,0.08); border-color: #0ea5a4; }
        .category-icon { font-size: 2.5rem; margin-bottom: 16px; display: block; }
        .category-title { font-size: 1.25rem; font-weight: 700; color: #1a1a2e; margin: 0 0 12px; }
        .category-desc { color: #4a4a6a; line-height: 1.7; margin: 0 0 16px; font-size: 0.95rem; }
        .category-plans { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 20px; }
        .plan-tag { background: #f0fdfd; color: #0ea5a4; padding: 4px 12px; border-radius: 100px; font-size: 0.75rem; font-weight: 600; }
        .category-footer { display: flex; align-items: center; justify-content: space-between; margin-top: auto; padding-top: 16px; border-top: 1px solid #e8e8f0; }
        .category-price { font-size: 0.95rem; color: #4a4a6a; }
        .category-price strong { color: #0ea5a4; font-size: 1.1rem; }
        .btn-sm { padding: 8px 16px; font-size: 0.85rem; }
        .category-disclaimer { font-size: 0.7rem; color: #9a9aab; margin: 8px 0 0; text-align: center; }

        /* Footer */
        .footer { background: #1a1a2e; color: #fff; padding: 60px 0 24px; }
        .footer-grid { display: grid; grid-template-columns: 2fr repeat(4, 1fr); gap: 40px; margin-bottom: 48px; }
        .footer-brand { max-width: 300px; }
        .footer-tagline { color: #8b8ba8; font-size: 0.9rem; margin: 16px 0 24px; line-height: 1.6; }
        .social-links { display: flex; gap: 12px; }
        .social-links a { width: 40px; height: 40px; border-radius: 10px; background: #2d2d4a; color: #8b8ba8; display: flex; align-items: center; justify-content: center; transition: all 0.2s; }
        .social-links a:hover { background: #0ea5a4; color: white; transform: translateY(-2px); }
        .footer-nav h4 { font-size: 0.85rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: #fff; margin: 0 0 16px; }
        .footer-nav ul { list-style: none; padding: 0; margin: 0; }
        .footer-nav li { margin-bottom: 10px; }
        .footer-nav a { color: #8b8ba8; text-decoration: none; font-size: 0.9rem; transition: color 0.2s; }
        .footer-nav a:hover { color: #0ea5a4; }
        .footer-bottom { padding-top: 24px; border-top: 1px solid #2d2d4a; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 12px; }
        .footer-bottom p { color: #6b6b8a; font-size: 0.85rem; margin: 0; }
        .footer-made { color: #6b6b8a; font-size: 0.8rem; margin: 0; }

        /* Responsive */
        @media (max-width: 1024px) {
          .hero-grid { grid-template-columns: 1fr; text-align: center; }
          .hero-content { order: 2; }
          .hero-visual { order: 1; max-width: 500px; margin: 0 auto; }
          .hero-cta { justify-content: center; }
          .hero-trust { justify-content: center; }
          .benefits-grid { grid-template-columns: repeat(2, 1fr); }
          .testimonials-grid { grid-template-columns: 1fr; max-width: 600px; margin: 0 auto; }
          .footer-grid { grid-template-columns: 1fr 1fr; }
          .footer-brand { grid-column: span 2; max-width: none; }
        }
        @media (max-width: 768px) {
          .nav-links { display: none; }
          .features-grid { grid-template-columns: 1fr; }
          .benefits-grid { grid-template-columns: 1fr; }
          .pricing-grid { grid-template-columns: 1fr; }
          .footer-grid { grid-template-columns: 1fr; }
          .footer-brand { grid-column: auto; }
        }
      `}</style>
    </>
  );
}