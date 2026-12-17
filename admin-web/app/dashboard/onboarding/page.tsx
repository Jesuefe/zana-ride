'use client';

import { useCallback, useEffect, useState } from 'react';
import { createAssistedDriver, createAssistedMerchant, getPendingOnboarding, getRiderRegistration, OnboardingKind } from '../../../lib/api/admin';
import OnboardingUploads from '../../../components/OnboardingUploads';

type AccountType = 'DRIVER' | 'MERCHANT';
const field = 'w-full rounded-xl border border-slate-200 bg-white px-3 py-3 text-sm text-slate-800 outline-none focus:border-[#00A082]';

const empty={email:'',phone:'',firstName:'',lastName:'',vehicle:'',plate:'',serviceType:'BIKE',driverMode:'BOTH',businessName:'',category:'GOODS',branch:'',whatsappPhone:''};

export default function AssistedOnboardingPage() {
  const [type,setType]=useState<AccountType>('DRIVER');
  const [form,setForm]=useState(empty);
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState('');
  const [account,setAccount]=useState<{kind:OnboardingKind;userId:string}|null>(null);
  const [application,setApplication]=useState<any>(null);
  const [pending,setPending]=useState<Array<{userId:string;name:string;phone:string}>>([]);
  const set=(key:string,value:string)=>setForm(v=>({...v,[key]:value}));
  const kind:OnboardingKind=type==='DRIVER'?'driver':'merchant';

  // Opened from a rider application (?registration=) or to finish an account (?resume=).
  useEffect(()=>{
    const query=new URLSearchParams(window.location.search);
    const resume=query.get('resume'),registration=query.get('registration');
    if(resume){const k=query.get('kind')==='merchant'?'merchant':'driver';setType(k==='driver'?'DRIVER':'MERCHANT');setAccount({kind:k,userId:resume});return;}
    if(registration)getRiderRegistration(registration).then(a=>{
      const [first,...rest]=String(a.fullName||'').trim().split(/\s+/);
      setApplication(a);
      setForm(v=>({...v,firstName:first||'',lastName:rest.join(' '),email:a.email||'',phone:a.phone||'',serviceType:/car/i.test(a.vehicleType)?'ECONOMY':'BIKE'}));
    }).catch((e:any)=>setError(e?.message||'Could not load the rider application.'));
  },[]);

  const loadPending=useCallback(()=>{getPendingOnboarding(kind).then(setPending).catch(()=>setPending([]));},[kind]);
  useEffect(()=>{if(!account)loadPending();},[account,loadPending]);

  const submit=async()=>{
    setSaving(true);setError('');
    try {
      const response=type==='DRIVER'
        ? await createAssistedDriver({email:form.email,phone:form.phone,firstName:form.firstName,lastName:form.lastName,vehicle:form.vehicle,plate:form.plate,serviceType:form.serviceType,driverMode:form.driverMode,registrationId:application?.id,sendEmail:false})
        : await createAssistedMerchant({email:form.email,phone:form.phone,firstName:form.firstName,lastName:form.lastName,businessName:form.businessName,category:form.category,branch:form.branch,whatsappPhone:form.whatsappPhone,sendEmail:false});
      setAccount({kind,userId:response.accountId});setForm(empty);setApplication(null);
      window.history.replaceState(null,'',`/dashboard/onboarding?resume=${response.accountId}&kind=${kind}`);
    } catch(e:any) { setError(e?.message||'Account could not be created.'); }
    finally { setSaving(false); }
  };
  const startOver=()=>{setAccount(null);setError('');window.history.replaceState(null,'','/dashboard/onboarding');};

  if(account)return <div className="mx-auto max-w-3xl space-y-5">
    <button onClick={startOver} className="text-sm font-bold text-[#00806A]">← New registration</button>
    <OnboardingUploads kind={account.kind} userId={account.userId}/>
  </div>;

  return <><div className="mx-auto max-w-3xl space-y-5">
    <div><p className="text-xs font-bold uppercase tracking-[.18em] text-[#00806A]">People & partners</p><h1 className="mt-1 text-2xl font-bold text-slate-900">Assisted onboarding</h1><p className="mt-2 text-sm text-slate-500">Register a driver or merchant while helping them in person: enter their details, add their documents and photos, then send their login email.</p></div>
    <div className="grid grid-cols-2 gap-2 rounded-2xl bg-slate-100 p-1">
      {(['DRIVER','MERCHANT'] as const).map(v=><button key={v} onClick={()=>{setType(v);setError('');setApplication(null);}} className={`rounded-xl px-4 py-3 text-sm font-bold ${type===v?'bg-white text-[#00806A] shadow-sm':'text-slate-500'}`}>{v==='DRIVER'?'Driver account':'Merchant account'}</button>)}
    </div>
    {application&&<div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900"><p className="font-bold">Converting a rider application: {application.fullName}</p><p className="mt-1">{application.vehicleType} · {application.powerType} · {application.location}. Check the details and add the plate and vehicle model.</p>{!application.email&&<p className="mt-1 font-semibold">This application has no email address. Ask the rider for one.</p>}</div>}
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <h2 className="mb-4 text-sm font-bold text-slate-900">Personal and login details</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        <input className={field} placeholder="First name" value={form.firstName} onChange={e=>set('firstName',e.target.value)}/>
        <input className={field} placeholder="Last name (optional)" value={form.lastName} onChange={e=>set('lastName',e.target.value)}/>
        <input className={field} placeholder="Email address" type="email" value={form.email} onChange={e=>set('email',e.target.value)}/>
        <input className={field} placeholder="Phone with country code" value={form.phone} onChange={e=>set('phone',e.target.value)}/>
      </div>
      {type==='DRIVER'?<div className="mt-5 space-y-3"><h2 className="text-sm font-bold text-slate-900">Driver and vehicle details</h2><div className="grid gap-3 sm:grid-cols-2">
        <input className={field} placeholder="Vehicle make / model" value={form.vehicle} onChange={e=>set('vehicle',e.target.value)}/>
        <input className={field} placeholder="Registration plate" value={form.plate} onChange={e=>set('plate',e.target.value.toUpperCase())}/>
        <select className={field} value={form.serviceType} onChange={e=>set('serviceType',e.target.value)}><option value="BIKE">Motorcycle</option><option value="ECONOMY">Economy car</option><option value="COMFORT">Comfort car</option></select>
        <select className={field} value={form.driverMode} onChange={e=>set('driverMode',e.target.value)}><option value="BOTH">Rides and deliveries</option><option value="RIDES">Rides only</option><option value="DELIVERIES">Deliveries only</option></select>
      </div></div>:<div className="mt-5 space-y-3"><h2 className="text-sm font-bold text-slate-900">Business details</h2><div className="grid gap-3 sm:grid-cols-2">
        <input className={field} placeholder="Business name" value={form.businessName} onChange={e=>set('businessName',e.target.value)}/>
        <select className={field} value={form.category} onChange={e=>set('category',e.target.value)}><option value="GOODS">General goods</option><option value="FOOD">Food & drinks</option><option value="GIFTS">Gifts</option></select>
        <input className={field} placeholder="Branch (optional)" value={form.branch} onChange={e=>set('branch',e.target.value)}/>
        <input className={field} placeholder="WhatsApp phone (optional)" value={form.whatsappPhone} onChange={e=>set('whatsappPhone',e.target.value)}/>
      </div></div>}
      <div className="mt-5 rounded-xl bg-slate-50 p-4 text-xs leading-5 text-slate-600">The account is created as pending approval. Nothing is emailed yet: you send the login email on the next step. Staff never see the password.</div>
      {error&&<p role="alert" className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      <button onClick={submit} disabled={saving||!form.email||!form.phone||!form.firstName||(type==='DRIVER'?(!form.vehicle||!form.plate):!form.businessName)} className="mt-5 w-full rounded-xl bg-[#00A082] px-5 py-3.5 text-sm font-bold text-white disabled:opacity-40">{saving?'Creating account…':'Save and continue to documents'}</button>
    </section>
    {pending.length>0&&<section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><h2 className="text-sm font-bold text-slate-900">Waiting for approval · finish where you left off</h2><ul className="mt-2 divide-y divide-slate-100">{pending.map(p=><li key={p.userId} className="flex items-center justify-between gap-3 py-2 text-sm"><span><span className="font-semibold text-slate-800">{p.name}</span> <span className="text-slate-400">{p.phone}</span></span><button onClick={()=>{setAccount({kind,userId:p.userId});window.history.replaceState(null,'',`/dashboard/onboarding?resume=${p.userId}&kind=${kind}`);}} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-bold text-[#00806A]">Continue</button></li>)}</ul></section>}
  </div></>;
}
