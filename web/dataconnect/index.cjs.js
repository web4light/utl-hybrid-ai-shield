const { queryRef, executeQuery, validateArgsWithOptions, mutationRef, executeMutation, validateArgs } = require('firebase/data-connect');

const InferenceRoute = {
  ROUTE_BLOCKED: "ROUTE_BLOCKED",
  ROUTE_ON_DEVICE_ONLY: "ROUTE_ON_DEVICE_ONLY",
  ROUTE_HYBRID_PREFER_LOCAL: "ROUTE_HYBRID_PREFER_LOCAL",
  ROUTE_CLOUD_FALLBACK: "ROUTE_CLOUD_FALLBACK",
}
exports.InferenceRoute = InferenceRoute;

const connectorConfig = {
  connector: 'utl-shield',
  service: 'utl-hybrid-ai-shield-service',
  location: 'europe-west1'
};
exports.connectorConfig = connectorConfig;

const upsertMyProfileRef = (dcOrVars, vars) => {
  const { dc: dcInstance, vars: inputVars} = validateArgs(connectorConfig, dcOrVars, vars);
  dcInstance._useGeneratedSdk();
  return mutationRef(dcInstance, 'UpsertMyProfile', inputVars);
}
upsertMyProfileRef.operationName = 'UpsertMyProfile';
exports.upsertMyProfileRef = upsertMyProfileRef;

exports.upsertMyProfile = function upsertMyProfile(dcOrVars, vars) {
  const { dc: dcInstance, vars: inputVars } = validateArgs(connectorConfig, dcOrVars, vars);
  return executeMutation(upsertMyProfileRef(dcInstance, inputVars));
}
;

const createFormTemplateRef = (dcOrVars, vars) => {
  const { dc: dcInstance, vars: inputVars} = validateArgs(connectorConfig, dcOrVars, vars, true);
  dcInstance._useGeneratedSdk();
  return mutationRef(dcInstance, 'CreateFormTemplate', inputVars);
}
createFormTemplateRef.operationName = 'CreateFormTemplate';
exports.createFormTemplateRef = createFormTemplateRef;

exports.createFormTemplate = function createFormTemplate(dcOrVars, vars) {
  const { dc: dcInstance, vars: inputVars } = validateArgs(connectorConfig, dcOrVars, vars, true);
  return executeMutation(createFormTemplateRef(dcInstance, inputVars));
}
;

const deleteMyFormTemplateRef = (dcOrVars, vars) => {
  const { dc: dcInstance, vars: inputVars} = validateArgs(connectorConfig, dcOrVars, vars, true);
  dcInstance._useGeneratedSdk();
  return mutationRef(dcInstance, 'DeleteMyFormTemplate', inputVars);
}
deleteMyFormTemplateRef.operationName = 'DeleteMyFormTemplate';
exports.deleteMyFormTemplateRef = deleteMyFormTemplateRef;

exports.deleteMyFormTemplate = function deleteMyFormTemplate(dcOrVars, vars) {
  const { dc: dcInstance, vars: inputVars } = validateArgs(connectorConfig, dcOrVars, vars, true);
  return executeMutation(deleteMyFormTemplateRef(dcInstance, inputVars));
}
;

const listPublicLanguagePacksRef = (dc) => {
  const { dc: dcInstance} = validateArgs(connectorConfig, dc, undefined);
  dcInstance._useGeneratedSdk();
  return queryRef(dcInstance, 'ListPublicLanguagePacks');
}
listPublicLanguagePacksRef.operationName = 'ListPublicLanguagePacks';
exports.listPublicLanguagePacksRef = listPublicLanguagePacksRef;

exports.listPublicLanguagePacks = function listPublicLanguagePacks(dcOrOptions, options) {
  
  const { dc: dcInstance, vars: inputVars, options: inputOpts } = validateArgsWithOptions(connectorConfig, dcOrOptions, options, undefined,false, false);
  return executeQuery(listPublicLanguagePacksRef(dcInstance, inputVars), inputOpts && { fetchPolicy: inputOpts.fetchPolicy });
}
;

const listMyFormTemplatesRef = (dc) => {
  const { dc: dcInstance} = validateArgs(connectorConfig, dc, undefined);
  dcInstance._useGeneratedSdk();
  return queryRef(dcInstance, 'ListMyFormTemplates');
}
listMyFormTemplatesRef.operationName = 'ListMyFormTemplates';
exports.listMyFormTemplatesRef = listMyFormTemplatesRef;

exports.listMyFormTemplates = function listMyFormTemplates(dcOrOptions, options) {
  
  const { dc: dcInstance, vars: inputVars, options: inputOpts } = validateArgsWithOptions(connectorConfig, dcOrOptions, options, undefined,false, false);
  return executeQuery(listMyFormTemplatesRef(dcInstance, inputVars), inputOpts && { fetchPolicy: inputOpts.fetchPolicy });
}
;

const getMyFormTemplateRef = (dcOrVars, vars) => {
  const { dc: dcInstance, vars: inputVars} = validateArgs(connectorConfig, dcOrVars, vars, true);
  dcInstance._useGeneratedSdk();
  return queryRef(dcInstance, 'GetMyFormTemplate', inputVars);
}
getMyFormTemplateRef.operationName = 'GetMyFormTemplate';
exports.getMyFormTemplateRef = getMyFormTemplateRef;

exports.getMyFormTemplate = function getMyFormTemplate(dcOrVars, varsOrOptions, options) {
  
  const { dc: dcInstance, vars: inputVars, options: inputOpts } = validateArgsWithOptions(connectorConfig, dcOrVars, varsOrOptions, options, true, true);
  return executeQuery(getMyFormTemplateRef(dcInstance, inputVars), inputOpts && { fetchPolicy: inputOpts.fetchPolicy });
}
;

const getMyProfileRef = (dc) => {
  const { dc: dcInstance} = validateArgs(connectorConfig, dc, undefined);
  dcInstance._useGeneratedSdk();
  return queryRef(dcInstance, 'GetMyProfile');
}
getMyProfileRef.operationName = 'GetMyProfile';
exports.getMyProfileRef = getMyProfileRef;

exports.getMyProfile = function getMyProfile(dcOrOptions, options) {
  
  const { dc: dcInstance, vars: inputVars, options: inputOpts } = validateArgsWithOptions(connectorConfig, dcOrOptions, options, undefined,false, false);
  return executeQuery(getMyProfileRef(dcInstance, inputVars), inputOpts && { fetchPolicy: inputOpts.fetchPolicy });
}
;
