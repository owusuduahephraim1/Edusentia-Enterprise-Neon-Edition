// Closed selection: URL values are keys only. All tenant attributes are fictional.
const schools={
  'private-basic':['Sunridge Academy','SRA-000001'],
  'public-basic':['Sunridge Municipal School','SMS-000002'],
  'public-shs':['Sunridge Senior High School','SSH-000003'],
  'private-shs':['Sunridge International College','SIC-000004']
};
const requested=new URLSearchParams(location.search).get('school');
const profileId=Object.prototype.hasOwnProperty.call(schools,requested)?requested:'private-basic';
const [schoolName,schoolCode]=schools[profileId];
const government=profileId.startsWith('public-'), senior=profileId.endsWith('-shs');
const ownership=government?'government':'private',institution=senior?'senior_high':'basic_jhs';
const classroom=senior?'SHS 1 Science':'Basic 4';
const standards={schemaVersion:1,ownership,levels:senior?['SHS']:['PRIMARY','JHS'],revision:1,evidence:[],school:{region:"Greater Accra",district:"Accra Metropolitan"},curriculumBindings:[],assessmentPolicies:[]};
window.demoProfile=Object.freeze({schoolName,schoolCode,profileId,government,senior});
