'use client';

import { useMemo, useState } from 'react';
import { ChevronDown, Search } from 'lucide-react';
import { useLang } from '../lib/LangContext';

type Item = { q: string; a: string };
type Group = { title: string; items: Item[] };

// Detailed answers, grouped by what a customer is trying to do. Keep these in step with the
// Terms of Service (landing/app/terms) whenever fees or rules change.
export const FAQ_GROUPS: Group[] = [
  {
    title: 'Getting started',
    items: [
      { q: 'What is Zana?', a: 'Zana is a Kigali-first app for rides, deliveries, ordering food and shopping from local markets. We connect you with independent drivers and merchants. Zana is a platform: drivers and merchants are independent, and we are not the party driving or cooking.' },
      { q: 'Who can use Zana?', a: 'Anyone aged 18 or over with a valid phone number. You need one account per person. Visitors and people from outside Rwanda are welcome.' },
      { q: 'How do I sign in?', a: 'Use your phone number and password, or sign in with Google. We send verification codes by WhatsApp. If you choose "Remember this device", you stay signed in on that phone until you change your password.' },
      { q: 'I forgot my password. What now?', a: 'On the sign-in screen tap "Forgot password" and follow the steps. If you do not get a code, check that WhatsApp is installed on the phone number you registered with, then chat with Support.' },
      { q: 'Which languages does Zana support?', a: 'English, French and Kinyarwanda. Change the language under Profile → Account settings.' },
    ],
  },
  {
    title: 'Rides',
    items: [
      { q: 'How do I book a ride?', a: 'On Home, enter where you are going. Your pickup comes from your live GPS location. Choose a ride type, check the fare shown, and confirm. We then offer the trip to nearby drivers.' },
      { q: 'Why does Zana need my live location?', a: 'Your pickup point is taken from your phone\'s live GPS so the driver finds you in the right place. If we cannot get your location, the app says so rather than guessing. Check that location is switched on for Zana in your phone settings.' },
      { q: 'How is the fare worked out?', a: 'The fare is based on the distance between your pickup and destination, and you see it before you book. At busy times a surge may apply, which is capped at 1.5 times the normal fare. The fare is for the route you booked, so to go somewhere else, cancel and book a new ride.' },
      { q: 'Can I add a stop during my ride?', a: 'Yes. Open your trip, tap Add stop under Route, and choose the place. You will see the extra fare before you send it, and your driver has to accept it. You get 5 free minutes at the stop; after that, waiting is billed per minute. To change your final destination, cancel and book a new ride.' },
      { q: 'Is there a charge for waiting?', a: 'Your driver waits free for a short time after arriving, and a countdown is shown in the app. Tap it to see the free time and the per-minute charge that applies after it ends. The waiting charge is added to your fare.' },
      { q: 'How do I cancel a ride?', a: 'Tap "Cancel ride" on the tracking screen. Cancelling before a driver sets off is free. After a driver has set off, a small fee may apply that reflects the distance already travelled.' },
      { q: 'My driver is taking too long or cannot be found.', a: 'Open the tracking screen to see the driver on the map and call them through the app (your number stays private). If they are not moving, cancel and rebook, or chat with Support and give your trip details.' },
      { q: 'I left something in the vehicle.', a: 'Open Ride history, choose the trip, and call your driver through the app. If you cannot reach them, chat with Support with the date, time and route.' },
      { q: 'Can I schedule a ride for later?', a: 'Yes. Choose "Schedule a ride" on Home, set the date and time, and we will confirm your booking.' },
    ],
  },
  {
    title: 'Deliveries and orders',
    items: [
      { q: 'How do I send a package?', a: 'Choose Delivery on Home, set pickup and drop-off, add the recipient\'s details and photograph the package. A rider collects and delivers it, and you can follow them live under Orders.' },
      { q: 'What can I not send?', a: 'Cash, illegal drugs, weapons, live animals, hazardous or flammable material, and anything unlawful. Riders may inspect a package before pickup. For valuable or fragile items, tell the rider in advance.' },
      { q: 'How do food orders work?', a: 'Pick a restaurant under Order Food, choose your items and pay. The restaurant prepares your order and a driver brings it to you. A basket can hold items from one shop at a time.' },
      { q: 'What is Market & Shop?', a: 'You list what you want from a market or shop. A Zana driver buys it for you and delivers it. The money for the goods is paid up front and passed to the driver only when they are at the market. Market prices vary from day to day.' },
      { q: 'What is Send a Gift?', a: 'You choose a gift or item, enter the recipient\'s name and address, and Zana delivers it for you.' },
      { q: 'Why is there a packaging charge on my food order?', a: 'Restaurants that use Zana packaging can pass the packaging cost through at checkout. It is shown before you pay.' },
      { q: 'My order is wrong, late or missing.', a: 'Chat with Support as soon as you can and include the order number. We help sort problems with the merchant, but the contract for the goods is between you and the merchant.' },
    ],
  },
  {
    title: 'Payments and wallet',
    items: [
      { q: 'How can I pay?', a: 'Rides can be paid from your Zana wallet, with mobile money (MTN or Airtel), or in cash. Shop and market orders must be paid before preparation starts, and cash is not accepted for them. Deliveries can be paid by wallet, mobile money or cash to the rider.' },
      { q: 'How do I top up my wallet?', a: 'Go to Wallet → Top up, enter the amount and your mobile money number, and approve the payment prompt on your phone. Your phone is charged exactly the amount you type, and the same amount is credited to your wallet.' },
      { q: 'Are there wallet fees?', a: 'A processing fee of 3.5% applies when you pay for something from your wallet, to cover the cost of topping it up. It is shown at checkout before you confirm. Withdrawing money from your wallet to mobile money costs RWF 300.' },
      { q: 'Can I get my wallet money back?', a: 'Yes, you can withdraw it to your mobile money. A refund of an unused top-up carries a fee of RWF 300 plus 3.5% of the top-up. The wallet is for paying for Zana services, does not earn interest and is not a bank deposit.' },
      { q: 'I was charged but my top-up did not arrive.', a: 'Wait a few minutes and refresh Wallet. If it still has not arrived, chat with Support and give the amount, time and the mobile money number used. Never share your PIN with anyone, including us.' },
      { q: 'How do refunds work?', a: 'Where a service was not delivered, we refund it, usually to your wallet. If you simply changed your mind after a driver travelled or goods were bought, we may not. Fees charged on the original payment are refunded with it.' },
      { q: 'Do you accept cards?', a: 'We are adding card payments for visitors and people without Rwandan mobile money. You will see the option in the payment screen once it is available to you.' },
      { q: 'What are Zana Points?', a: 'Points are rewards you earn as you use Zana. See Profile → Zana Points for your balance and what you can use it for.' },
    ],
  },
  {
    title: 'Safety',
    items: [
      { q: 'What safety tools does Zana have?', a: 'Go to Profile → Safety to set an emergency contact and manage your safety preferences. During a trip you can share your trip link and use the safety options on the tracking screen. Your driver cannot see your phone number.' },
      { q: 'What should I do in an emergency?', a: 'Contact local emergency services first. The Zana emergency alert is for real emergencies only, and misusing it delays help for someone who needs it. For non-urgent safety concerns, report them in Support so we can act on them.' },
      { q: 'How do I report a driver or merchant?', a: 'Chat with Support, choose "Safety concern" if someone was at risk, and give the trip or order number. Abuse, harassment, discrimination, threats and violence lead to account removal.' },
    ],
  },
  {
    title: 'Your account and privacy',
    items: [
      { q: 'How do I change my details?', a: 'Go to Profile → Account settings to update your name, email and password. Keep your phone number current because it is how we reach you.' },
      { q: 'What do you do with my data?', a: 'We use your details to run rides, deliveries and payments, and we do not sell your information or share it with advertisers. Read the full Privacy Policy at zanaride.rw/privacy.' },
      { q: 'How do I delete my account or get a copy of my data?', a: 'Go to Profile → Account settings → Request account deletion. Our operations team then closes your account. If your wallet still has money, open live chat and ask support to pay it out to you first, because we cannot delete an account that holds a balance. To get a copy of your data, ask in live chat. We may keep financial records where the law requires it, with your identity removed where possible.' },
      { q: 'Someone else is using my account.', a: 'Change your password at once under Profile → Account settings, then open live chat so we can secure it. Anything done from your account is treated as done by you, so tell us quickly.' },
    ],
  },
  {
    title: 'The app',
    items: [
      { q: 'The app is slow or something is not working.', a: 'Check your connection and update to the latest version. Close and reopen the app. If the problem continues, chat with Support and choose "App not working" so our technical team is alerted.' },
      { q: 'I am not getting notifications or calls.', a: 'Allow notifications for Zana in your phone settings and turn off battery saving for the app. Zana can ring you for driver calls even when the app is closed once notifications are allowed.' },
      { q: 'What is a Zana location code?', a: 'A short code that represents your exact GPS location. Share it when it is hard to explain an address.' },
      { q: 'How can I reach Zana?', a: 'The fastest way is the live chat at the top of this page. You can also message us on WhatsApp, using the button on this page.' },
    ],
  },
];

export default function HelpFaq() {
  const { t } = useLang();
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<string | null>(null);

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return FAQ_GROUPS;
    return FAQ_GROUPS
      .map(g => ({ ...g, items: g.items.filter(i => i.q.toLowerCase().includes(q) || i.a.toLowerCase().includes(q)) }))
      .filter(g => g.items.length > 0);
  }, [query]);

  return (
    <div>
      <label className="relative mb-4 block">
        <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
        <input
          value={query}
          onChange={e => setQuery(e.target.value)}
          placeholder={t('Search help articles')}
          aria-label={t('Search help articles')}
          className="w-full rounded-xl border border-gray-200 bg-white py-3 pl-9 pr-3 text-sm"
        />
      </label>
      {groups.length === 0 && <p className="rounded-xl bg-gray-50 p-4 text-sm text-gray-500">{t('No answers match your search. Chat with Zana Support and we will help.')}</p>}
      {groups.map(group => (
        <div key={group.title} className="mb-5">
          <h3 className="mb-2 text-xs font-extrabold uppercase tracking-[0.12em] text-gray-400">{t(group.title)}</h3>
          <div className="space-y-2">
            {group.items.map(item => {
              const id = `${group.title}:${item.q}`;
              const isOpen = open === id || query.trim().length > 0;
              return (
                <div key={id} className="rounded-xl bg-white shadow-sm">
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setOpen(open === id ? null : id)}
                    className="flex w-full items-center justify-between gap-3 p-4 text-left"
                  >
                    <span className="text-sm font-semibold text-gray-900">{t(item.q)}</span>
                    <ChevronDown size={16} className={`shrink-0 text-gray-400 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
                  </button>
                  {isOpen && <p className="px-4 pb-4 text-sm leading-relaxed text-gray-600">{t(item.a)}</p>}
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
