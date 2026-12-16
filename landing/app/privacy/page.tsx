import LegalPage from '../../components/LegalPage';

export const metadata = {
  title: 'Privacy Policy',
  description: 'How Zana collects, uses and protects your information.',
  alternates: { canonical: '/privacy' },
  robots: { index: true, follow: true },
};

export default function Privacy() {
  return (
    <LegalPage title="Privacy Policy" updated="16 December 2026">
      <p className="legal-intro">
        This policy explains what Zana collects, why, and what you can do about
        it. It is written to be read rather than to satisfy a lawyer, and it
        describes what the app actually does.
      </p>

      <p>
        Zana is operated by Bastion Holdings Ltd in Kigali, Rwanda. If anything
        here is unclear, write to{' '}
        <a href="mailto:hello@zanaride.rw">hello@zanaride.rw</a>.
      </p>

      <h2>Who is responsible for your data</h2>
      <p>
        Bastion Holdings Ltd is the data controller for the information described here. We handle
        personal data under Rwanda&rsquo;s Law No. 058/2021 on the protection of personal data and
        privacy, and we aim to meet its requirements. This policy applies to customers, drivers and
        merchants, and to visitors to our websites. Where something applies to only one group, we
        say so.
      </p>

      <h2>What we collect</h2>

      <h3>Information you give us</h3>
      <ul>
        <li>Your name, phone number and email address when you create an account</li>
        <li>Your email address, which is required for customer registration</li>
        <li>Addresses you save, such as home or work</li>
        <li>Photographs you take of packages when sending a delivery</li>
        <li>Ratings and comments you leave</li>
        <li>If you sign in with Google, the name, email address and profile details Google shares with us</li>
        <li>Messages and details you send to Support, including your name, phone, email and any references or photographs you attach</li>
        <li>Delivery recipient details you enter, such as a recipient&rsquo;s name, phone number and address</li>
        <li>Your emergency contact, if you set one</li>
        <li>
          <strong>Drivers and merchants</strong> also give us identity and business details: national
          ID or passport and driving licence information, a profile photograph and passport-style
          photo, vehicle and registration details, business name, opening hours, menu and location,
          and the mobile money number where we pay you
        </li>
      </ul>

      <h3>Location</h3>
      <p>
        Zana is a transport service, so location is central to how it works.
        What we collect depends on who you are.
      </p>
      <p>
        <strong>If you are a customer</strong>, we collect your location only
        while you are using the app — to set your pickup point, show nearby
        shops, and follow your ride or delivery on the map. We do not collect
        your location when the app is closed.
      </p>
      <p>
        <strong>If you are a driver</strong>, we collect your location
        continuously while you are online and carrying a job,{' '}
        <strong>including when the app is in the background and your screen is
        off</strong>. This is necessary: a customer waiting for a parcel needs
        to see where it is, and we cannot offer you nearby work without knowing
        where you are. Location collection stops when you go offline. You can
        withdraw this permission at any time in your phone settings, though the
        driver app cannot function without it.
      </p>

      <h3>Payments</h3>
      <p>
        Payments are processed by our payment providers. Zana stores a record of
        the amount, the method used, and a reference number.{' '}
        <strong>We never see or store your card number, PIN, or mobile money
        password.</strong> Card details are entered on the payment provider&rsquo;s
        own page, not ours.
      </p>

      <h3>Photographs and files</h3>
      <p>
        Photographs and documents you upload, such as package photos, merchant images and driver
        documents, are stored with our file-storage provider and delivered through its content
        network so that they load quickly.
      </p>

      <h3>Collected automatically</h3>
      <ul>
        <li>Device type and operating system version</li>
        <li>Records of trips, deliveries and orders</li>
        <li>Records of calls made through the app — the fact of the call and its duration, never its content</li>
        <li>Error reports when something goes wrong</li>
        <li>Your language setting and approximate network information such as IP address</li>
        <li>Records of how you use the service, for example the screens you open, so we can find and fix faults and prevent fraud</li>
        <li>A notification token that identifies your phone to Google&rsquo;s Firebase Cloud Messaging service, so we can deliver call and order alerts even when the app is closed</li>
        <li>If you choose &ldquo;Remember this device&rdquo;, a random sign-in token for that device (we keep only a scrambled hash of it), with the device name, IP address and last-used time. It expires after 30 days without use, and signing out removes it</li>
      </ul>

      <h2>What we do with it</h2>
      <ul>
        <li>Match you with a driver, or match a driver with a job</li>
        <li>Show a live position so customers can follow a ride or parcel</li>
        <li>Calculate fares and delivery fees from distance</li>
        <li>Process payments and keep a record for your wallet history</li>
        <li>Let you and your driver call each other without exchanging numbers</li>
        <li>Respond to an emergency alert, which shares your location with our safety team</li>
        <li>Investigate a dispute about a delivery, using the pickup and drop-off photographs</li>
        <li>Fix problems and improve the service</li>
        <li>Send pre-launch, early-access and launch updates to your email and phone number when you have opted in</li>
        <li>Verify your identity and phone number, and sign you in securely, including by sending codes over WhatsApp</li>
        <li>Prevent fraud, abuse and safety incidents, for example by flagging accounts that attract repeated low ratings or unusual payment activity for a person to review</li>
        <li>Answer your questions and complaints through Support</li>
        <li>Verify drivers and merchants, pay them, and assess whether they meet our standards</li>
        <li>Meet legal, tax and regulatory duties, including answering lawful requests from licensing and law-enforcement authorities</li>
      </ul>
      <p>
        We rely on these grounds: to carry out our agreement with you (running your rides, orders and
        payments), your consent (for example location permission and marketing messages), our
        legitimate interests (security, fraud prevention and improving the service), and legal
        obligations (tax and regulatory records). Decisions about suspending an account are made or
        reviewed by a person, not decided by software alone.
      </p>
      <p>
        We do not sell your information. We do not share it with advertisers.
      </p>

      <h2>Who else sees it</h2>
      <p>Only where it is needed to provide the service:</p>
      <ul>
        <li>
          <strong>Your driver</strong> sees your first name, your pickup and
          drop-off, and can call you through the app. They do not see your phone
          number.
        </li>
        <li>
          <strong>A merchant</strong> sees what you ordered and a delivery
          address. They do not see your other activity.
        </li>
        <li>
          <strong>A Zana driver on a market run</strong> sees your shopping list
          and delivery address so they can buy and deliver the goods.
        </li>
        <li>
          <strong>Our payment providers</strong> (including Eversend for mobile
          money collections and payouts) receive the amount, your phone number
          and a reference to process a charge or payout. Where card payments are
          offered, the card provider handles your card details directly.
        </li>
        <li>
          <strong>Google</strong> provides the maps, place search and distance
          calculations we use, and sign-in with Google if you choose it. They
          receive the locations and queries needed to do this.
        </li>
        <li>
          <strong>Our hosting and file-storage providers</strong> store our
          servers, database backups and the photographs you upload.
        </li>
        <li>
          <strong>Our messaging providers</strong>, including the WhatsApp verification
          service we use, receive your phone number to send verification codes and alerts and,
          if you opted in, launch updates.
        </li>
        <li>
          <strong>Google (Firebase Cloud Messaging)</strong> receives your
          notification token and the text of an alert so it can reach your phone.
        </li>
        <li>
          <strong>Our call provider (LiveKit)</strong> carries the audio of
          calls between you and your driver. We do not record calls.
        </li>
        <li>
          <strong>Our email provider</strong> receives your email address to send
          verification messages and, if you opted in, launch updates.
        </li>
        <li>
          <strong>Authorities</strong>, where we are legally required to
          disclose, or where there is a genuine risk to someone&rsquo;s safety.
        </li>
      </ul>

      <h2>Sending data outside Rwanda</h2>
      <p>
        Some of the providers above, such as Google, our messaging and storage providers, operate
        servers in other countries, so your information may be processed outside Rwanda. Where that
        happens, we share only what is needed and use providers that commit to protecting it, in line
        with the requirements of Rwandan law.
      </p>

      <h2>How long we keep it</h2>
      <ul>
        <li>Account details, for as long as your account exists</li>
        <li>Trip and order history, for seven years, because tax law requires it</li>
        <li>Package photographs, for 30 days, then deleted automatically</li>
        <li>Location traces, for 90 days</li>
        <li>Notification tokens, until you sign out, uninstall the app or the token stops working</li>
        <li>Support conversations and tickets, for as long as needed to resolve the issue and for up to three years afterwards, so we can handle repeat problems and complaints</li>
        <li>Driver and merchant verification documents, while the account is active and for a reasonable period afterwards where we need them for safety, disputes or the law</li>
        <li>Marketing sign-ups, until you opt out</li>
      </ul>
      <p>
        When we no longer need information, we delete it or remove what identifies you. Records we
        must keep by law are kept for the legally required period.
      </p>

      <h2>Your rights and choices</h2>
      <ul>
        <li>Location permission can be withdrawn in your phone settings at any time</li>
        <li>You can ask for a copy of the personal data we hold about you, and ask us what we do with it</li>
        <li>You can correct your details in the app, or ask us to correct anything that is wrong</li>
        <li>You can ask us to delete your data or close your account, subject to records we must keep by law</li>
        <li>You can object to, or ask us to restrict, certain uses of your data, and withdraw consent you have given, without affecting what happened before</li>
        <li>You can ask for your data in a form you can take to another service, where that is practical</li>
        <li>You can opt out of pre-launch and promotional updates at any time by contacting support</li>
      </ul>
      <p>
        To use any of these rights, write to{' '}
        <a href="mailto:hello@zanaride.rw">hello@zanaride.rw</a> from the email address on your
        account, or use Help &amp; Support in the app. We may need to confirm who you are first, and we
        will reply within a reasonable time. If you are not happy with how we have handled your
        data, you can complain to us, and you also have the right to complain to Rwanda&rsquo;s
        data protection authority, the National Cyber Security Authority (NCSA).
      </p>
      <p>
        Deleting your account removes your personal details. Financial records
        are retained where the law requires it, with your identity removed where
        possible.
      </p>

      <h2>Cookies and similar technologies</h2>
      <p>
        Our apps and websites use small files and device storage to keep you signed in, remember your
        language and device preferences, and keep the service secure. We do not use them to show you
        third-party advertising. You can clear or block them in your browser or phone settings, but
        parts of Zana may then not work.
      </p>

      <h2>Security</h2>
      <p>
        Traffic between the app and our servers is encrypted. Passwords are
        hashed and cannot be read by us. Access to production data is limited to
        the people who need it. No system is perfect, and we will tell you
        promptly if something happens that affects you, and report it to the authorities where the law
        requires. You can help by keeping your password and verification codes private. We will never
        ask for your PIN or mobile money password.
      </p>

      <h2>Children</h2>
      <p>
        Zana is not for anyone under 18. We do not knowingly collect information
        from children and do not allow children to hold accounts. If you believe a child has an account, write to us and we
        will remove it.
      </p>

      <h2>Changes</h2>
      <p>
        If we change this policy in a way that matters, we will tell you in the
        app before it takes effect. The date at the top always reflects the
        current version.
      </p>

      <h2>Contact</h2>
      <p>
        Bastion Holdings Ltd
        <br />
        Kigali, Rwanda
        <br />
        <a href="mailto:hello@zanaride.rw">hello@zanaride.rw</a>
      </p>
    </LegalPage>
  );
}
