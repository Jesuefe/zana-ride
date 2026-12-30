'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { registerDriver } from '../../lib/api/auth';
import { ApiError } from '../../lib/api/client';
import { useLang } from '../../lib/LangContext';
import VehiclePicker, { VehicleChoice } from '../../components/VehiclePicker';

const services: { value: 'BIKE' | 'ECONOMY' | 'COMFORT' | 'BICYCLE'; label: string }[] = [
  { value: 'BIKE', label: 'Moto' },
  { value: 'BICYCLE', label: 'Bicycle (deliveries)' },
  { value: 'ECONOMY', label: 'Car (Basic)' },
  { value: 'COMFORT', label: 'Car (Premium)' },  // translated at render via dt()
];

export default function SignupPage() {
  const router = useRouter();
  const { dt } = useLang();
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [vehicle, setVehicle] = useState('');
  const [car, setCar] = useState<VehicleChoice | null>(null);
  const [listFailed, setListFailed] = useState(false);
  const [plate, setPlate] = useState('');
  const [serviceType, setServiceType] = useState<'BIKE' | 'ECONOMY' | 'COMFORT' | 'BICYCLE'>('BIKE');
  const [acceptedLegal, setAcceptedLegal] = useState(false);
  const [confirmedAdult, setConfirmedAdult] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const valid =
    firstName.trim() &&
    lastName.trim() &&
    /\S+@\S+\.\S+/.test(email) &&
    phone.replace(/\D/g, '').length >= 9 &&
    password.length >= 6 &&
    (serviceType === 'BICYCLE' || listFailed ? vehicle.trim() : car) &&
    (serviceType === 'BICYCLE' || plate.trim()) &&
    confirmedAdult &&
    acceptedLegal;

  const handleSignup = async () => {
    if (!valid || loading) return;
    setLoading(true);
    setError(null);
    try {
      await registerDriver({
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        email: email.trim(),
        phone: `+250${phone.replace(/\D/g, '')}`,
        password,
        confirmedAdult: true,
        vehicle: car && serviceType !== 'BICYCLE' && !listFailed ? `${car.make} ${car.model}` : vehicle.trim(),
        ...(car && serviceType !== 'BICYCLE' && !listFailed ? { vehicleMake: car.make, vehicleModel: car.model, vehicleColor: car.color, vehicleBodyType: car.bodyType } : {}),
        plate: serviceType === 'BICYCLE' ? 'BICYCLE' : plate.trim(),
        serviceType: serviceType === 'BICYCLE' ? 'BIKE' : serviceType,
        ...(serviceType === 'BICYCLE' ? { vehicleKind: 'BICYCLE' as const } : {}),
      });
      router.push('/documents');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : dt('Could not reach the server.'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="p-6 animate-fade-in">
      <button onClick={() => router.back()} className="w-9 h-9 rounded-full bg-gray-100 flex items-center justify-center mb-4">
        <ArrowLeft size={16} />
      </button>

      <h1 className="text-2xl font-bold text-gray-900">{dt('Apply to drive')}</h1>
      <p className="text-sm text-zana-muted mt-1">{dt('Your account needs approval before you can go online.')}</p>

      <div className="mt-6 space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <input
            value={firstName}
            onChange={(e) => setFirstName(e.target.value)}
            placeholder={dt('First name')}
            className="border border-zana-border rounded-lg px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-zana-primary/30"
            autoFocus
          />
          <input
            value={lastName}
            onChange={(e) => setLastName(e.target.value)}
            placeholder={dt('Last name')}
            className="border border-zana-border rounded-lg px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-zana-primary/30"
          />
        </div>
        <input
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          type="email"
          placeholder={dt('Email address')}
          className="w-full border border-zana-border rounded-lg px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-zana-primary/30"
        />
        <div className="flex gap-2">
          <div className="border border-zana-border rounded-lg px-3 flex items-center text-sm">RW +250</div>
          <input
            value={phone}
            onChange={(e) => setPhone(e.target.value.replace(/\D/g, '').slice(0, 9))}
            placeholder={dt('788 123 456')}
            inputMode="numeric"
            className="flex-1 border border-zana-border rounded-lg px-3 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-zana-primary/30"
          />
        </div>
        <input
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          type="password"
          placeholder={dt('Password (min. 6 characters)')}
          className="w-full border border-zana-border rounded-lg px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-zana-primary/30"
        />

        <div className="pt-2">
          <p className="text-xs font-medium text-zana-muted mb-2">{dt('Vehicle type')}</p>
          <div className="grid grid-cols-2 gap-2">
            {services.map((s) => (
              <button
                key={s.value}
                onClick={() => setServiceType(s.value)}
                className={`py-2.5 rounded-lg text-xs font-semibold border-1.5 ${
                  serviceType === s.value ? 'border-zana-primary bg-zana-primary-light text-zana-primary' : 'border-zana-border text-gray-600'
                }`}
                style={{ borderWidth: 1.5 }}
              >
                {dt(s.label)}
              </button>
            ))}
          </div>
        </div>

        {serviceType !== 'BICYCLE' && (
          <div className={listFailed ? 'hidden' : 'rounded-lg border border-zana-border p-3'}>
            <p className="mb-2 text-xs font-medium text-zana-muted">{dt('Your car or motorbike')}</p>
            <VehiclePicker key={serviceType === 'BIKE' ? 'moto' : 'car'} onlyMoto={serviceType === 'BIKE'} onChange={setCar} onFailed={() => setListFailed(true)} />
          </div>
        )}
        <input
          value={vehicle}
          onChange={(e) => setVehicle(e.target.value)}
          placeholder={serviceType === 'BICYCLE' ? dt('Bicycle description (e.g. Red mountain bike)') : dt('Vehicle description (e.g. TVS Motorcycle - Black)')}
          className={`w-full border border-zana-border rounded-lg px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-zana-primary/30 ${serviceType !== 'BICYCLE' && !listFailed ? 'hidden' : ''}`}
        />
        {serviceType === 'BICYCLE' ? (
          <p className="rounded-lg bg-zana-primary-light px-4 py-3 text-xs font-semibold text-zana-primary">{dt('Bicycle couriers deliver food and small items up to 4 km. You only need your National ID and photos of yourself and your bicycle. No licence or plate.')}</p>
        ) : (
        <input
          value={plate}
          onChange={(e) => setPlate(e.target.value)}
          placeholder={dt('License plate')}
          className="w-full border border-zana-border rounded-lg px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-zana-primary/30"
          onKeyDown={(e) => e.key === 'Enter' && valid && handleSignup()}
        />
        )}
      </div>

      <label className="mt-4 flex items-start gap-2.5 text-xs leading-5 text-zana-muted cursor-pointer">
        <input
          type="checkbox"
          checked={confirmedAdult}
          onChange={(e) => setConfirmedAdult(e.target.checked)}
          required
          className="mt-1 h-4 w-4 shrink-0 accent-zana-primary"
        />
        <span>I confirm that I am 18 years old or older.</span>
      </label>

      <label className="mt-4 flex items-start gap-2.5 text-xs leading-5 text-zana-muted cursor-pointer">
        <input
          type="checkbox"
          checked={acceptedLegal}
          onChange={(e) => setAcceptedLegal(e.target.checked)}
          required
          className="mt-1 h-4 w-4 shrink-0 accent-zana-primary"
        />
        <span>
          I have read and agree to Zana&apos;s{" "}
          <a href="https://zanaride.rw/terms" target="_blank" rel="noopener noreferrer" className="font-semibold text-zana-primary underline">Terms of Service</a>
          {" "}and{" "}
          <a href="https://zanaride.rw/privacy" target="_blank" rel="noopener noreferrer" className="font-semibold text-zana-primary underline">Privacy Policy</a>.
        </span>
      </label>

      {error && <p className="text-xs text-zana-error mt-3">{error}</p>}

      <button
        disabled={!valid || loading}
        onClick={handleSignup}
        className="w-full mt-6 bg-zana-primary text-white font-semibold py-3 rounded-lg disabled:opacity-40 hover:bg-zana-primary-dark transition-colors active:scale-[0.98]"
      >
        {loading ? dt('Submitting…') : dt('Submit Application')}
      </button>

      <p className="text-center text-sm text-zana-muted mt-4">
        {dt('Already approved?')}{' '}
        <Link href="/login" className="text-zana-primary font-semibold">
          {dt('Log in')}
        </Link>
      </p>
    </div>
  );
}
