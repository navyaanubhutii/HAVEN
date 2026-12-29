import React from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  Calendar,
  Camera,
  CheckCircle2,
  ChefHat,
  Clock3,
  Leaf,
  Plus,
  ShoppingBasket,
  Sparkles,
  WifiOff,
} from 'lucide-react';
import {
  HouseholdInsightHighlight,
  InventoryItem,
  MealPlanItem,
  PredictionReport,
  Recipe,
  ScreenType,
} from '../types';
import { computeDaysAndStatus, computePantryHealthScore } from '../services/store';

interface HomeScreenProps {
  inventory: InventoryItem[];
  suggestedRecipe?: Recipe;
  userName?: string | null;
  mealPlanItems?: MealPlanItem[];
  predictions?: PredictionReport;
  insightHighlights?: HouseholdInsightHighlight[];
  isBackendOnline?: boolean;
  onNavigate: (screen: ScreenType) => void;
  onSelectRecipe: (recipe: Recipe) => void;
}

const dayLabel = (days: number | null) =>
  days === null
    ? 'Unknown'
    : days < 0
      ? 'Expired'
      : days === 0
        ? 'Today'
        : days === 1
          ? 'Tomorrow'
          : `In ${days} days`;

export const HomeScreen: React.FC<HomeScreenProps> = ({
  inventory,
  suggestedRecipe,
  userName,
  mealPlanItems = [],
  predictions,
  insightHighlights = [],
  isBackendOnline = true,
  onNavigate,
  onSelectRecipe,
}) => {
  const items = inventory.map((item) => ({ ...item, ...computeDaysAndStatus(item.expiryDate) }));
  const urgent = items
    .filter((item): item is typeof item & { daysRemaining: number } => item.daysRemaining !== null && item.daysRemaining <= 3)
    .sort((a, b) => a.daysRemaining - b.daysRemaining);
  const freshness = computePantryHealthScore(inventory);
  const freshCount = items.filter((item) => item.daysRemaining !== null && item.daysRemaining > 3).length;
  const nextToUse = urgent.filter((item) => item.daysRemaining >= 0);
  const today = new Intl.DateTimeFormat('en-IN', { weekday: 'long', month: 'long', day: 'numeric' }).format(new Date());
  const greetingBase =
    new Date().getHours() < 12 ? 'Good morning' : new Date().getHours() < 17 ? 'Good afternoon' : 'Good evening';
  const greeting = userName ? `${greetingBase}, ${userName.split(' ')[0]}` : greetingBase;

  return (
    <div className="haven-dashboard animate-fade-in pb-28">
      <section className="haven-intro">
        <div className="haven-eyebrow">
          <span className="haven-live-dot" /> YOUR HOME, IN HARMONY <span className="haven-eyebrow-line" />
        </div>
        <div className="haven-intro-heading">
          <div>
            <p className="haven-date">{today}</p>
            <h1>
              {greeting}
              <span className="haven-heading-stop">.</span>
            </h1>
            <p className="haven-intro-copy">A calmer, smarter way to care for everything in your kitchen.</p>
          </div>
          <div className="haven-sun-mark" aria-hidden="true">
            <Leaf size={34} strokeWidth={1.3} />
          </div>
        </div>
      </section>

      {!isBackendOnline && (
        <div className="haven-local-notice" role="status">
          <WifiOff size={17} />
          <span>Local-first mode is active. Pantry and shopping changes remain on this device.</span>
        </div>
      )}

      <section className="haven-hero">
        <div className="haven-hero-orb haven-hero-orb-one" />
        <div className="haven-hero-orb haven-hero-orb-two" />
        <div className="haven-hero-content">
          <div className="haven-hero-top">
            <span>
              <Sparkles size={14} /> YOUR DAILY BRIEFING
            </span>
            <span className="haven-hero-edition">HAVEN / 03</span>
          </div>
          <div className="haven-hero-grid">
            <div className="haven-hero-main">
              <h2>
                {urgent.length === 0
                  ? 'Everything is in its place.'
                  : `${urgent.length} little thing${urgent.length === 1 ? '' : 's'} need your care.`}
              </h2>
              <p>
                {urgent.length === 0
                  ? 'Your pantry is looking good. A little attention today goes a long way.'
                  : `${nextToUse.length} item${nextToUse.length === 1 ? '' : 's'} to enjoy soon, with thoughtful ideas to help you use what you have.`}
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  onClick={() => onNavigate(urgent.length ? 'pantry' : 'recipes')}
                  className="haven-hero-button"
                >
                  {urgent.length ? 'See what needs attention' : 'Explore recipe ideas'} <ArrowUpRight size={17} />
                </button>
                <button
                  onClick={() => onNavigate('copilot')}
                  className="haven-hero-button"
                >
                  Ask HAVEN Copilot <Sparkles size={16} />
                </button>
              </div>
            </div>
            <button
              onClick={() => onNavigate('insights')}
              className="haven-health-orbit"
              aria-label={`View pantry health: ${freshness} percent`}
            >
              <div
                className="haven-health-ring"
                style={{ background: `conic-gradient(#d6f19d ${freshness}%, rgba(255,255,255,.17) 0)` }}
              >
                <div className="haven-health-center">
                  <strong>
                    {freshness}
                    <small>%</small>
                  </strong>
                  <span>HEALTH</span>
                </div>
              </div>
              <span className="haven-health-caption">
                PANTRY PULSE <ArrowUpRight size={13} />
              </span>
            </button>
          </div>
          <div className="haven-hero-bottom">
            <span>
              <CheckCircle2 size={15} /> {freshCount} fresh & thriving
            </span>
            <span>
              <Clock3 size={15} /> {nextToUse.length} to use soon
            </span>
            <span>
              <Calendar size={15} /> {mealPlanItems.length} planned meal{mealPlanItems.length === 1 ? '' : 's'}
            </span>
          </div>
        </div>
      </section>

      <section className="haven-section">
        <div className="haven-section-heading">
          <div>
            <p className="haven-section-kicker">THE THINGS THAT MATTER</p>
            <h2>Your kitchen, at a glance</h2>
          </div>
          <button onClick={() => onNavigate('pantry')}>
            Open pantry <ArrowUpRight size={16} />
          </button>
        </div>
        <div className="haven-stat-grid">
          <button className="haven-stat-card" onClick={() => onNavigate('pantry')}>
            <span className="haven-stat-symbol">◈</span>
            <strong>{items.length.toString().padStart(2, '0')}</strong>
            <span>Items in your care</span>
            <small>
              YOUR PANTRY <ArrowUpRight size={12} />
            </small>
          </button>
          <button className="haven-stat-card haven-stat-card-warm" onClick={() => onNavigate('pantry')}>
            <span className="haven-stat-symbol">✳</span>
            <strong>{urgent.length.toString().padStart(2, '0')}</strong>
            <span>Need a little love</span>
            <small>
              UP NEXT <ArrowUpRight size={12} />
            </small>
          </button>
          <button className="haven-stat-card haven-stat-card-soft" onClick={() => onNavigate('insights')}>
            <span className="haven-stat-symbol">✦</span>
            <strong>{(predictions?.predictions.length ?? 0).toString().padStart(2, '0')}</strong>
            <span>Restock signals</span>
            <small>
              PREDICTIONS <ArrowUpRight size={12} />
            </small>
          </button>
        </div>
      </section>

      {insightHighlights.length > 0 && (
        <section className="haven-section">
          <div className="haven-section-heading">
            <div>
              <p className="haven-section-kicker">GROUNDED HOUSEHOLD SIGNALS</p>
              <h2>What HAVEN noticed</h2>
            </div>
            <button onClick={() => onNavigate('insights')}>
              See predictions <ArrowRight size={16} />
            </button>
          </div>
          <div className="haven-priority-list">
            {insightHighlights.slice(0, 3).map((hl, idx) => (
              <button
                key={hl.id}
                className="haven-priority-item"
                onClick={() => onNavigate(hl.targetScreen)}
              >
                <span className="haven-item-index">{String(idx + 1).padStart(2, '0')}</span>
                <span className="haven-priority-name">
                  <strong>{hl.message}</strong>
                  <small className="capitalize">{hl.basis.replace('_', ' ')}</small>
                </span>
                <ArrowUpRight className="haven-priority-arrow" size={17} />
              </button>
            ))}
          </div>
        </section>
      )}

      <section className="haven-section">
        <div className="haven-section-heading">
          <div>
            <p className="haven-section-kicker">BEFORE IT'S TOO LATE</p>
            <h2>
              Use these first <span className="haven-section-flower">✳</span>
            </h2>
          </div>
          <button onClick={() => onNavigate('pantry')}>
            View all <ArrowRight size={16} />
          </button>
        </div>
        <div className="haven-priority-list">
          {urgent.length === 0 ? (
            <div className="haven-empty">
              <Leaf size={28} />
              <strong>Nothing urgent on your shelf.</strong>
              <span>You're all caught up. Enjoy that feeling.</span>
            </div>
          ) : (
            urgent.slice(0, 4).map((item, idx) => (
              <button key={item.id} className="haven-priority-item" onClick={() => onNavigate('pantry')}>
                <span className={`haven-item-index ${item.daysRemaining < 0 ? 'is-expired' : ''}`}>
                  {String(idx + 1).padStart(2, '0')}
                </span>
                <span className="haven-priority-name">
                  <strong>{item.name}</strong>
                  <small>
                    {item.quantity} {item.unit} · {item.storageLocation}
                  </small>
                </span>
                <span className={`haven-due ${item.daysRemaining <= 0 ? 'haven-due-urgent' : ''}`}>
                  {dayLabel(item.daysRemaining)}
                </span>
                <ArrowUpRight className="haven-priority-arrow" size={17} />
              </button>
            ))
          )}
        </div>
      </section>

      <section className="haven-recipe-feature">
        <div className="haven-recipe-text">
          <span className="haven-recipe-kicker">
            <Sparkles size={14} /> KITCHEN INTELLIGENCE
          </span>
          <h2>
            Good food.
            <br />
            <em>Nothing wasted.</em>
          </h2>
          <p>
            {suggestedRecipe
              ? `Top match: ${suggestedRecipe.title} (${suggestedRecipe.pantryUtilizationPct ?? 0}% from your pantry).`
              : 'Thoughtful meals begin with what is already in your kitchen.'}
          </p>
          <button
            onClick={() => {
              if (suggestedRecipe) onSelectRecipe(suggestedRecipe);
              onNavigate('recipes');
            }}
          >
            Explore Kitchen Intelligence <ArrowUpRight size={17} />
          </button>
        </div>
        <div className="haven-recipe-illustration" aria-hidden="true">
          <span>✳</span>
          <span>◌</span>
          <span>✺</span>
        </div>
      </section>

      <section className="haven-section haven-quick-section">
        <div className="haven-section-heading">
          <div>
            <p className="haven-section-kicker">AT YOUR FINGERTIPS</p>
            <h2>Make space for better</h2>
          </div>
        </div>
        <div className="haven-actions">
          <button onClick={() => onNavigate('add-item')}>
            <span className="haven-action-icon">
              <Plus size={23} />
            </span>
            <span>
              <strong>Add something</strong>
              <small>Keep your pantry in sync</small>
            </span>
            <ArrowUpRight size={18} />
          </button>
          <button onClick={() => onNavigate('scan')}>
            <span className="haven-action-icon">
              <Camera size={22} />
            </span>
            <span>
              <strong>Scan a receipt</strong>
              <small>Photo, text, or CSV import</small>
            </span>
            <ArrowUpRight size={18} />
          </button>
          <button onClick={() => onNavigate('meal-planner')}>
            <span className="haven-action-icon">
              <Calendar size={22} />
            </span>
            <span>
              <strong>Meal planner</strong>
              <small>Plan Monday–Sunday meals</small>
            </span>
            <ArrowUpRight size={18} />
          </button>
          <button onClick={() => onNavigate('copilot')}>
            <span className="haven-action-icon">
              <Sparkles size={22} />
            </span>
            <span>
              <strong>HAVEN Copilot</strong>
              <small>Ask about your household</small>
            </span>
            <ArrowUpRight size={18} />
          </button>
          <button onClick={() => onNavigate('shopping')}>
            <span className="haven-action-icon">
              <ShoppingBasket size={22} />
            </span>
            <span>
              <strong>Shopping list</strong>
              <small>Only buy what you need</small>
            </span>
            <ArrowUpRight size={18} />
          </button>
          <button onClick={() => onNavigate('recipes')}>
            <span className="haven-action-icon">
              <ChefHat size={22} />
            </span>
            <span>
              <strong>Find a recipe</strong>
              <small>Cook with intention</small>
            </span>
            <ArrowUpRight size={18} />
          </button>
        </div>
      </section>
      <footer className="haven-dashboard-footer">
        A LITTLE MORE INTENTIONAL, EVERY DAY. <span>✳</span> HAVEN
      </footer>
    </div>
  );
};
