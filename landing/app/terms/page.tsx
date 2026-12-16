import LegalPage from '../../components/LegalPage';

export const metadata = {
  title: 'Terms of Service',
  description: 'The terms you agree to when you use Zana as a customer, driver or merchant.',
  alternates: { canonical: '/terms' },
  robots: { index: true, follow: true },
};

export default function Terms() {
  return (
    <LegalPage title="Terms of Service" updated="16 December 2026">
      <p className="legal-intro">
        These terms are the agreement between you and Zana. They cover customers, drivers and
        merchants who use the Zana apps and websites. Using Zana means you accept them. If you do
        not accept them, please do not use the service.
      </p>

      <p>
        Zana is operated by Bastion Holdings Ltd, a company registered in Rwanda, with its service
        based in Kigali (&ldquo;Zana&rdquo;, &ldquo;we&rdquo;, &ldquo;us&rdquo;). Questions to{' '}
        <a href="mailto:hello@zanaride.rw">hello@zanaride.rw</a> or{' '}
        <a href="mailto:support@zanaride.rw">support@zanaride.rw</a>. Our{' '}
        <a href="/privacy">Privacy Policy</a> explains how we handle your information and forms part
        of these terms.
      </p>

      <h2>1. What Zana is, and what it is not</h2>
      <p>
        Zana is a technology platform. It connects people who need a ride or a delivery with
        independent drivers, and connects customers with shops, restaurants and markets.{' '}
        <strong>We are a platform, not a transport company, a restaurant or a retailer.</strong>
      </p>
      <ul>
        <li>Drivers are independent contractors. They are not our employees or agents, and they bring and are responsible for their own vehicle, licence, insurance and permits</li>
        <li>Merchants sell their own goods on their own terms and are responsible for what they sell</li>
        <li>Zana does not own, lease or license vehicles, and does not itself provide transport</li>
        <li>We take responsibility for the platform working properly. We are not the party driving the motorcycle, cooking the food or selling the goods</li>
      </ul>
      <p>
        Where the law requires Zana or a driver to hold a licence for the service offered, we aim to
        operate within the licensing rules that apply to the service in Rwanda, and we may change,
        limit or pause features as those rules develop.
      </p>

      <h2>2. Who can use Zana, and your account</h2>
      <ul>
        <li>You must be 18 or over and able to enter a binding agreement</li>
        <li>Give accurate details and keep your phone number and email current, because that is how we reach you</li>
        <li>One account per person. Do not create accounts to get around a suspension or a limit</li>
        <li>Keep your password and any verification codes to yourself. Anything done from your account is treated as done by you</li>
        <li>Tell us immediately if you think someone else has access to your account</li>
        <li>We may ask you to verify your identity, phone number or documents, and may refuse or limit an account until you do</li>
      </ul>

      <h2>3. Rides</h2>
      <p>
        The fare shown before you book is what you will be charged for that journey, based on the
        distance between the points you selected. You can ask your driver to add one stop to
        a ride. The extra fare is shown before you send the request and applies only if the driver accepts. You get 5 free
        minutes at the stop; after that a waiting charge applies. A waiting charge also applies after the free waiting
        time at pickup shown in the app has ended. At busy times a surge may apply. Any surge is shown before you confirm
        and does not exceed 1.5 times the normal fare.
      </p>
      <p>
        Drivers accept jobs at their own discretion. We cannot guarantee a driver will be available,
        and arrival times are estimates affected by traffic, weather and road conditions.
      </p>
      <p>
        Cancelling before a driver has set off is free. Cancelling after a driver has set off may incur a
        fee reflecting the distance they have already travelled.
      </p>
      <ul>
        <li>Your pickup is taken from your phone&rsquo;s live location. You are responsible for being at the pickup point</li>
        <li>Use a helmet or seat belt where one is provided, and follow the driver&rsquo;s reasonable safety instructions</li>
        <li>Do not carry anything illegal or dangerous, and do not ask a driver to break traffic law</li>
        <li>You are responsible for damage you cause to a vehicle, and may be charged a reasonable cleaning or repair fee</li>
      </ul>

      <h2>4. Deliveries</h2>
      <p>
        Riders inspect packages before pickup. You may not send cash, illegal drugs, weapons, live
        animals, hazardous or flammable material, stolen goods, or anything unlawful. Attempting to
        do so ends your account and may be reported to the authorities.
      </p>
      <p>
        For anything valuable or fragile, tell the rider before pickup. We are not liable for loss or
        damage to items whose nature or value you did not disclose. Give an accurate address and a
        recipient who can be reached. If a delivery fails because the recipient cannot be found or
        refuses it, you may still be charged for the journey made.
      </p>

      <h2>5. Orders from shops, restaurants and markets</h2>
      <ul>
        <li>Merchants set their own prices and are responsible for the quality, safety, description and legality of what they sell, including allergen information. Tell the merchant about allergies before ordering</li>
        <li>For market runs, a Zana driver buys the goods on your behalf at the price on the day, which varies. The money for the goods is paid up front and passed to the driver only when they are at the market</li>
        <li>A basket holds items from a single shop or market, because an order can only be prepared and collected from one place at a time. Starting an order elsewhere replaces the current basket</li>
        <li>Shop, restaurant and market orders must be paid before preparation begins. Cash is not accepted for them</li>
        <li>Where a restaurant uses Zana packaging, a packaging charge may be added at checkout and is shown before you pay</li>
        <li>Partner offers and combos are set by Zana and the merchant. Delivery, packaging and processing fees are charged on top of a combo price unless the offer says otherwise</li>
      </ul>
      <p>
        Problems with goods should be raised with us promptly, ideally on the same day. We will help
        resolve them with the merchant, but the contract for the goods is between you and the
        merchant.
      </p>

      <h2>6. Prices, fees and payment</h2>
      <ul>
        <li>Prices and fees are shown in Rwandan francs (RWF) before you confirm. Taxes are included where they apply</li>
        <li>Rides may be paid by wallet, mobile money or cash. Deliveries may be paid by wallet, mobile money or cash to the rider. Card payments will be offered where available</li>
        <li>Payments by mobile money and card are handled by licensed payment providers. We do not see or store your PIN, mobile money password or full card number</li>
        <li>Zana charges merchants and drivers a commission on completed jobs, which is set out in their own agreements with us</li>
        <li>We may change prices and fees. A change applies to bookings made after it takes effect</li>
        <li>If a payment fails or is reversed, we may recover the amount from you, including from your wallet</li>
      </ul>

      <h3>Your Zana wallet</h3>
      <ul>
        <li>The wallet holds money for paying for Zana services. It is not a bank account, does not earn interest and is not a deposit protected by any deposit scheme</li>
        <li>When you top up, your mobile money account is debited the amount you enter, and the same amount is credited to your wallet</li>
        <li>A processing fee of 3.5% applies to wallet checkouts, to recover the cost of topping up. It is shown before you confirm and is refunded with the purchase if that purchase is refunded</li>
        <li>You can withdraw wallet money to your mobile money account. A withdrawal fee of RWF 300 applies, and your payment provider may set a minimum amount</li>
        <li>A refund of an unused top-up carries a fee of RWF 300 plus 3.5% of the top-up</li>
        <li>We may place a hold on or limit a wallet where we suspect fraud, a payment dispute, or a breach of these terms, and release it once resolved</li>
      </ul>

      <h2>7. Cancellations and refunds</h2>
      <p>
        Refunds are considered case by case. Where a service was not delivered, or an order was not
        fulfilled through our fault or the merchant&rsquo;s, we refund it, normally to your wallet.
        Where you simply changed your mind after a driver travelled or goods were bought, we may
        not. We may ask for details or photographs before deciding. A refund is made to the method
        and account you paid with unless we agree otherwise.
      </p>

      <h2>8. Your conduct</h2>
      <p>You agree not to:</p>
      <ul>
        <li>Abuse, harass, discriminate against, threaten or hurt a driver, merchant, rider, member of staff or another customer. This applies whichever side of a transaction you are on</li>
        <li>Use Zana for anything unlawful, fraudulent or misleading, including false claims, fake orders, promotion abuse, or chargeback abuse</li>
        <li>Share your account, sell or transfer it, or use someone else&rsquo;s</li>
        <li>Spoof your location, interfere with the apps, scrape or reverse-engineer them, or probe our systems for weaknesses</li>
        <li>Contact a driver or merchant through Zana to arrange work outside the platform in order to avoid fees</li>
        <li>Misuse the emergency alert. It is for emergencies, and misusing it delays a response to someone who needs it</li>
      </ul>
      <p>Breaking these rules may lead to suspension or closure, withholding of refunds owed, and reporting to the authorities.</p>

      <h2>9. Ratings, content and communications</h2>
      <p>
        You can rate deliveries, merchants and drivers, and may upload photographs and messages. Content
        must reflect your actual experience, be lawful, and not infringe anyone&rsquo;s rights. You
        keep ownership of what you post, and you give us a free, non-exclusive licence to store,
        display and use it to run, secure and improve Zana. We remove ratings and content that are
        abusive, false, or placed by someone who was not party to the transaction.
      </p>
      <p>
        We send service messages such as verification codes, receipts and trip or order updates. We
        send verification codes and alerts over WhatsApp, and may also use notifications and email.
        Promotional messages are sent only where you have agreed, and you can opt out at any time.
      </p>

      <h2>10. Drivers and merchants</h2>
      <p>
        If you register as a driver or merchant, additional terms may apply to you in your onboarding
        and in-app agreements. In summary:
      </p>
      <ul>
        <li>Drivers must hold the licences, permits, insurance and documents the law requires, keep them valid, and provide genuine documents and photographs for verification</li>
        <li>Drivers are free to accept or decline jobs, are responsible for their own taxes, fuel, maintenance and vehicle, and must treat customers with respect</li>
        <li>Merchants must price honestly, keep their menu, stock and opening hours accurate, prepare orders safely, and comply with food, health and tax rules</li>
        <li>We pay earnings to the driver&rsquo;s or merchant&rsquo;s Zana balance or mobile money account, after commission and any fees, subject to withdrawal limits, PINs and checks we apply to prevent fraud</li>
        <li>We may suspend or close an account that risks customers, fails verification, or breaks these terms, and may withhold sums needed to settle a dispute or fraud</li>
      </ul>

      <h2>11. Safety</h2>
      <p>
        Your safety matters to us, but you remain responsible for your own decisions. Zana offers
        safety tools such as emergency contacts, trip sharing and an emergency alert. They do not
        replace emergency services. In an emergency, contact local emergency services first.
        Calls between you and your driver go through the app so that numbers stay private. We do not
        record calls.
      </p>

      <h2>12. Our intellectual property</h2>
      <p>
        The Zana name, logo, apps, websites and software belong to us or our licensors. We give you a
        personal, revocable, non-transferable licence to use the apps for their intended purpose.
        You may not copy, modify, resell or reverse-engineer them, or use our name or branding without
        written permission.
      </p>

      <h2>13. Availability and changes to the service</h2>
      <p>
        We work to keep Zana running, but we cannot promise it will never be unavailable or free of
        errors. Network outages, payment provider failures, power cuts and maintenance happen. We may
        change, suspend or end any feature, and we may limit the service in some areas or at some
        times.
      </p>

      <h2>14. Where our responsibility ends</h2>
      <ul>
        <li>We are not liable for the conduct of a driver, merchant or customer, for goods sold by a merchant, or for loss arising from a journey you chose to take</li>
        <li>We are not liable for loss we could not reasonably have foreseen, for lost profit or business, or for failures caused by events outside our control, such as outages of mobile networks, payment providers or power</li>
        <li>Where we are liable to you, our liability is limited to the amount you paid for the service in question</li>
        <li>You agree to compensate us for loss we suffer because you broke these terms or the law, or because of content you submitted</li>
      </ul>
      <p>
        Nothing in these terms excludes liability that cannot be excluded by law, or removes the rights
        you have under Rwandan consumer law.
      </p>

      <h2>15. Complaints and disputes</h2>
      <p>
        If something goes wrong, tell us first through Help &amp; Support in the app, by email to{' '}
        <a href="mailto:support@zanaride.rw">support@zanaride.rw</a>, or on +250 796 682 924. We will
        acknowledge your complaint and try to resolve it promptly. If we cannot agree, you may take
        the matter to the relevant Rwandan consumer protection or regulatory authority, or to the
        courts.
      </p>

      <h2>16. Suspending or ending your account</h2>
      <p>
        You can close your account at any time by writing to us or using the options in the app. We may
        suspend or close an account that breaks these terms, is used fraudulently, or puts someone at
        risk. Where we can, we will tell you why. Money you are owed in your wallet will be returned to
        you, less amounts you owe us. Sections that by their nature should continue, such as those on
        payment, liability and disputes, continue after your account ends.
      </p>

      <h2>17. Changes to these terms</h2>
      <p>
        We may update these terms. Material changes will be shown in the app or on this page before
        they take effect, and the date at the top will change. Continuing to use Zana afterwards means
        you accept them.
      </p>

      <h2>18. General</h2>
      <ul>
        <li>These terms, our Privacy Policy and any in-app terms that apply to you are the whole agreement between us on the service</li>
        <li>If a part of these terms cannot be enforced, the rest still applies</li>
        <li>If we do not enforce a right straight away, we have not given it up</li>
        <li>You may not transfer your rights under these terms. We may transfer ours to a successor of the service, for example in a restructuring</li>
        <li>These terms are available in English. Translations are for convenience, and where they differ the English version applies</li>
      </ul>

      <h2>19. Governing law</h2>
      <p>
        These terms are governed by the laws of Rwanda, and disputes fall to the courts of Kigali.
      </p>

      <h2>Contact</h2>
      <p>
        Bastion Holdings Ltd
        <br />
        Kigali, Rwanda
        <br />
        <a href="mailto:hello@zanaride.rw">hello@zanaride.rw</a>
        <br />
        <a href="mailto:support@zanaride.rw">support@zanaride.rw</a> &middot; +250 796 682 924
      </p>
    </LegalPage>
  );
}
