const shapes={
  courses:<path d="M3 4h6l3 2 3-2h6v15h-6l-3 2-3-2H3zM12 6v15"/>,
  assignments:<><rect x="4" y="3" width="16" height="18" rx="3"/><path d="m8 9 2 2 5-5M8 16h8"/></>,
  files:<path d="M3 7V5a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v11H3z"/>,
  notifications:<path d="M5 17h14l-2-3V9a5 5 0 0 0-10 0v5zM10 21h4"/>,
  meetings:<><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4M17 3v4M3 11h18"/></>,
  search:<><circle cx="10" cy="10" r="6"/><path d="m15 15 5 5"/></>
};

export function CampusIcon({kind}){
  return <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.65"
    strokeLinecap="round" strokeLinejoin="round">{shapes[kind]}</svg>;
}
