// Illustrative stock photography. Keep manager-provided photos intact on reseeding.
const base='https://caternest-client.vercel.app/media/packages/';
const urls=(...ids:number[])=>ids.map(id=>`${base}${id}.webp`);
export const packageMedia:Record<string,string[]>={
 'Classic Wedding Table':urls(2306281,14731626,17315407),
 'Golden Wedding Feast':urls(16120244,14731637,2306281),
 'Corporate Lunch Table':urls(8102212,6222,35552990),
 'Executive Gathering':urls(6222,17315407,8102212),
 'Birthday Celebration':urls(33038492,5610325,35552990),
 'Birthday Grand Feast':urls(5610325,33038492,8818732),
 'Garden Grill':urls(25463409,10024438,35552990),
 'Outdoor Picnic':urls(10024438,25463409,33038492),
 'Family Classics':urls(35552990,14731626,8818732),
 'Family Celebration':urls(8818660,8818732,14731637),
};
export const categoryMedia:Record<string,string>={
 'Wedding':urls(2306281)[0], 'Corporate':urls(8102212)[0], 'Birthday':urls(33038492)[0], 'Outdoor':urls(25463409)[0], 'Family Gathering':urls(8818660)[0], 'Engagement & Holud':urls(17315407)[0], 'Iftar & Eid':urls(35552990)[0], 'Seminar & Conference':urls(6222)[0], 'Milad & Aqiqah':urls(14731626)[0], 'School & University Events':urls(5610325)[0],
};
