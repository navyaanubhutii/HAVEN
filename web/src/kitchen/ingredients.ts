// Canonical aliases are explicit equivalences, not fuzzy substring guesses.
const groups: Record<string, string[]> = {
  'pigeon peas split':['toor dal','tur dal','arhar dal','tuvar dal','togari bele','thuvaram paruppu','kandi pappu','toor dhal'],
  'mung beans split':['moong dal','mung dal','hesaru bele','pasi paruppu','pesara pappu','cherupayar parippu'],
  'black gram split':['urad dal','udad dal','uddina bele','ulutham paruppu','minapa pappu'],
  'red lentils':['masoor dal','masoor','red lentil'],
  'chickpeas':['chana','kabuli chana','chickpea','kondakadalai','kadala'],
  'split chickpeas':['chana dal','bengal gram dal','kadle bele','kadalai paruppu'],
  'whole wheat flour':['atta','chakki atta','godhi hittu','godhuma pindi'],
  'refined wheat flour':['maida','all purpose flour','plain flour'],
  'semolina':['sooji','suji','rava','rawa','uppit rave'],
  'flattened rice':['poha','aval','avalakki','beaten rice','atukulu'],
  'rice':['chawal','akki','arisi',' biyyam','sona masoori','basmati rice','raw rice','white rice'],
  'cooked rice':['steamed rice','leftover rice','cooked white rice'],
  'cumin':['jeera','jeerige','seeragam','jeelakarra','cumin seeds'],
  'turmeric':['haldi','arisina','manjal','pasupu','turmeric powder'],
  'coriander leaves':['dhania leaves','cilantro','kothmir','kothambari soppu','kothamalli','coriander leaf'],
  'coriander seeds':['dhania seeds','coriander seed','dhania powder','coriander powder'],
  'asafoetida':['hing','perungayam','ingu'],
  'fenugreek leaves':['methi leaves','fresh methi','menthya soppu'],
  'fenugreek seeds':['methi seeds','menthulu'],
  'mustard seeds':['rai','sarson seeds','sasive','kadugu','avalu'],
  'curd':['dahi','yogurt','plain yogurt','mosaru','thayir','perugu','thayiru'],
  'jaggery':['gud','gur','bella','vellam','bellam'],
  'sesame seeds':['til','ellu','nuvvulu','sesame'],
  'finger millet flour':['ragi flour','ragi hittu','nachni flour'],
  'pearl millet flour':['bajra flour','sajje flour'],
  'sorghum flour':['jowar flour','jolada hittu'],
  'gram flour':['besan','kadalai maavu','chana flour'],
  'potato':['potatoes','aloo','alu','aalugadde','urulai kizhangu','bangaladumpa'],
  'onion':['onions','pyaz','pyaaz','eerulli','vengayam','ullipaya'],
  'tomato':['tomatoes','tamatar','thakkali'],
  'spinach':['palak','baby spinach','palak soppu','keerai'],
  'egg':['eggs','brown eggs','anda','mutte','muttai'],
  'garlic':['garlic cloves','lahsun','bellulli','poondu','vellulli'],
  'ginger':['adrak','shunti','inji','allam'],
  'green peas':['peas','matar','batani'],
  'peanuts':['peanut','groundnut','groundnuts','moongphali'],
  'cashews':['cashew','kaju','godambi'],
  'oil':['cooking oil','vegetable oil','refined oil'],
  'milk':['whole milk','toned milk','cow milk','haalu','paal','palu'],
  'paneer':['indian cottage cheese'],
  'coconut':['fresh coconut','grated coconut','nariyal','kayi','thengai','kobbari'],
  'curry leaves':['curry leaf','karivepaku','karibevu','karuveppilai'],
  'green chilli':['green chillies','green chili','green chilies','hari mirch','hasiru menasinakayi'],
  'lemon':['lemons','nimbu','nimbe hannu'],
  'carrot':['carrots','gajar'],
  'cucumber':['cucumbers','kheera','southekayi'],
  'chicken':['boneless chicken','koli','kozhi','kodi'],
  'prawns':['prawn','shrimp','royyalu','jhinga','chemmeen','chingri'],
  'goat meat':['mutton goat','goat','bakra meat'],
  'fish':['machli','meen','machha','maach','chepa'],
  'eggplant':['brinjal','baingan','badane','kathirikai','vankaya','begun'],
  'baby eggplant':['baby brinjal','small eggplant'],
  'bottle gourd':['lauki','sorakaya','sorekai','doodhi','sorakkai'],
  'bitter gourd':['karela','hagalkayi','pavakkai','kakarakaya'],
  'okra':['bhindi','bendakaya','vendakkai','bendekayi'],
  'cabbage':['patta gobi','ele kosu','muttaikose'],
  'cauliflower':['gobi','phool gobi'],
  'beetroot':['beet','chukandar'],
  'black eyed peas':['lobia','alasande','karamani','cowpeas'],
  'whole black gram':['whole urad dal','sabut urad','black urad'],
  'horse gram':['kulthi','hurali','kollu','ulavalu'],
  'green beans':['french beans','haricot beans'],
  'spring onion':['scallion','scallions','green onions'],
  'cooked kidney beans':['boiled rajma','cooked rajma'],
  'cooked white beans':['boiled white beans'],
  'raw banana':['green banana','raw plantain'],
  'sweet corn':['corn kernels','sweetcorn'],

  'cooked chickpeas':['boiled chickpeas','leftover chickpeas','chickpeas cooked'],
  'cooked idli':['idli','leftover idli'],
  'cooked roti':['roti','chapati','leftover roti'],
  'cooked dal':['leftover dal','cooked lentils'],
  'salt':['table salt','namak','uppu'],
  'water':['drinking water'],
};
const scripts:Record<string,string[]> = {
 'rice':['चावल','ಅಕ್ಕಿ','அரிசி','బియ్యం','അരി'],
 'curd':['दही','ಮೊಸರು','தயிர்','పెరుగు','തൈര്'],
 'milk':['दूध','ಹಾಲು','பால்','పాలు','പാൽ'],
 'onion':['प्याज','ಈರುಳ್ಳಿ','வெங்காயம்','ఉల్లిపాయ','സവാള'],
 'potato':['आलू','ಆಲೂಗಡ್ಡೆ','உருளைக்கிழங்கு','బంగాళాదుంప'],
 'turmeric':['हल्दी','ಅರಿಶಿನ','மஞ்சள்','పసుపు','മഞ്ഞൾ'],
 'cumin':['जीरा','ಜೀರಿಗೆ','சீரகம்','జీలకర్ర','ജീരകം'],
 'whole wheat flour':['आटा','ಗೋಧಿ ಹಿಟ್ಟು'],
 'refined wheat flour':['मैदा','மைதா'],
 'semolina':['सूजी','रवा','ರವೆ','ரவை','రవ్వ'],
 'pigeon peas split':['तूर दाल','अरहर दाल','ತೊಗರಿ ಬೇಳೆ','துவரம் பருப்பு','కందిపప్పు','toor daal','tur dhal'],
 'jaggery':['गुड़','ಬೆಲ್ಲ','வெல்லம்','బెల్లం','ശർക്കര'],
 'black chickpeas':['kala chana','black chana','karuppu kondakadalai'],
 'ginger':['अदरक','ಶುಂಠಿ','இஞ்சி','అల్లం','ഇഞ്ചി'],
 'garlic':['लहसुन','ಬೆಳ್ಳುಳ್ಳಿ','பூண்டு','వెల్లుల్లి','വെളുത്തുള്ളി'],
};
for(const [key,aliases] of Object.entries(scripts))groups[key]=[...(groups[key]||[]),...aliases];
export function cleanIngredient(value:string):string {
  return value.normalize('NFKC').toLowerCase().replace(/\b\d+(?:\.\d+)?\s*(?:kg|kgs|g|gm|gms|grams?|ml|l|ltr|litres?|packs?|pcs?)\b/g,' ')
    .replace(/\b(?:fresh|organic|premium|classic|amul|aashirvaad|tata sampann|mtr)\b/g,' ').replace(/[^\p{L}\p{M}\p{N}\s]/gu,' ').replace(/\s+/g,' ').trim();
}
const lookup = new Map<string,string>();
for(const [key,aliases] of Object.entries(groups)) for(const alias of [key,...aliases]) lookup.set(cleanIngredient(alias),key);
export function canonicalIngredient(value:string):string { const clean=cleanIngredient(value);return lookup.get(clean) || clean; }
export const ingredientAliases = (value:string):string[] => {const key=canonicalIngredient(value);return [key,...(groups[key]||[])];};
export interface Measures {cupMl:number;katoriMl:number}
export const defaultMeasures:Measures={cupMl:240,katoriMl:150};
export function baseQuantity(qty:number,unit:string,measures=defaultMeasures):{qty:number;unit:string}{
  const u=unit.trim().toLowerCase();
  const factors:Record<string,[string,number]>={kg:['g',1000],g:['g',1],gm:['g',1],gram:['g',1],grams:['g',1],l:['ml',1000],ml:['ml',1],tsp:['ml',5],tbsp:['ml',15],cup:['ml',measures.cupMl],cups:['ml',measures.cupMl],katori:['ml',measures.katoriMl],pcs:['pcs',1],piece:['pcs',1],pieces:['pcs',1],dozen:['pcs',12]};
  const f=factors[u];return f?{qty:qty*f[1],unit:f[0]}:{qty,unit:u};
}
// Only compatible units are converted. Unknown density/pinch/pack is not guessed.
export function convertQuantity(qty:number,from:string,to:string,measures=defaultMeasures):number|null{
  const a=baseQuantity(qty,from,measures),b=baseQuantity(1,to,measures);
  return a.unit===b.unit && b.qty>0?a.qty/b.qty:null;
}

export const isCookedIngredient=(name:string)=>canonicalIngredient(name).startsWith('cooked ');
