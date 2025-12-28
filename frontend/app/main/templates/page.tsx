'use client';

import { useEffect, useState } from 'react';
import { FiFile, FiFileText, FiExternalLink, FiDownload, FiTrash2, FiPlus } from 'react-icons/fi';
import { useAuth } from '@/lib/AuthContext';
import { api } from '@/lib/api';
import type { Template } from '@/lib/types';

export default function TemplatesPage() {
  const [templates, setTemplates] = useState<Template[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const { userProfile } = useAuth();

  // Modal state
  const [creatingType, setCreatingType] = useState<'excel' | 'inspection' | null>(null);
  const [newTemplateName, setNewTemplateName] = useState('');

  // Load all templates
  useEffect(() => {
    const loadTemplates = async () => {
      try {
        const data = await api.templates.getAll();
        if (data.success) {
          const mappedTemplates: Template[] = [
            ...data.excelTemplates.map(t => ({ ...t, type: 'excel' as const })),
            ...data.inspectionTemplates.map(t => ({ ...t, type: 'inspection'as const })),
          ];
          setTemplates(mappedTemplates);
        } else {
          setError(data.message || 'Failed to load templates');
        }
      } catch (err: any) {
        setError(err.message || 'Failed to load templates');
      } finally {
        setLoading(false);
      }
    };
    loadTemplates();
  }, []);

  // Handle create button click -> open modal
  const handleCreateClick = (type: 'excel' | 'inspection') => {
    setCreatingType(type);
    setNewTemplateName('');
  };

  // Submit creation
  const handleCreateSubmit = async () => {
    if (!newTemplateName || !creatingType) return;
    try {
      const newTemplate = await api.templates.create(newTemplateName, creatingType);
      setTemplates(prev => [...prev, { ...newTemplate, type: creatingType }]);
      setCreatingType(null);
      alert('Template created successfully!');
    } catch (err: any) {
      alert(err.message || 'Failed to create template');
    }
  };

  // Render table
  const renderTable = (list: Template[]) => (
    <div className="overflow-x-auto">
      <table className="min-w-full table-fixed divide-y divide-gray-200">
       <thead className="bg-gray-50">
         <tr>
           <th className="w-1/2 px-4 py-2 text-left text-sm font-medium text-gray-500">
              Name
           </th>
           <th className="w-1/4 px-4 py-2 text-left text-sm font-medium text-gray-500">
             Created At
           </th>
           <th className="w-1/4 px-4 py-2 text-right text-sm font-medium text-gray-500">
              Actions
            </th>
         </tr>
       </thead>

       <tbody className="bg-white divide-y divide-gray-200">
          {list.map(template => (
           <tr key={template.id} className="hover:bg-gray-50">
              {/* Name */}
              <td className="px-4 py-2 text-gray-800">
               <div className="flex items-center gap-2">
                 {template.type === 'excel' ? (
                    <FiFileText className="text-blue-600" />
                  ) : (
                    <FiFile className="text-purple-600" />
                 )}
                  <span className="truncate">{template.name}</span>
                </div>
              </td>

              {/* Created At */}
              <td className="px-4 py-2 text-gray-500">
                {template.createdAt
                  ? new Date(template.createdAt).toLocaleDateString()
                  : '-'}
              </td>

              {/* Actions */}
              <td className="px-4 py-2 text-right">
                <div className="inline-flex items-center gap-2 justify-end">
                  <button
                    onClick={() => template.url && window.open(template.url, '_blank')}
                    className="inline-flex items-center gap-1 px-3 py-1 text-sm text-blue-600 border border-blue-600 rounded hover:bg-blue-50 transition"
                  >
                    <FiExternalLink />
                    Open
                  </button>

                  {template.downloadUrl && (
                    <button
                      onClick={() => window.open(template.downloadUrl, '_blank')}
                      className="inline-flex items-center gap-1 px-3 py-1 text-sm text-green-600 border border-green-600 rounded hover:bg-green-50 transition"
                    >
                     <FiDownload />
                     Download
                    </button>
                  )}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );


  if (loading) return <p>Loading templates...</p>;
  if (error) return <p className="text-red-600">{error}</p>;

  const excelTemplates = templates.filter(t => t.type === 'excel');
  const inspectionTemplates = templates.filter(t => t.type === 'inspection');

  return (
    <div className="space-y-16">
      {/* Excel Templates Section */}
      <section>
        <div className="flex justify-between items-center mb-4">
          <h2 className="text-2xl font-bold text-gray-900">Excel Templates</h2>
          {userProfile?.position === 'rbi_lead' && (
            <button
              onClick={() => handleCreateClick('excel')}
              className="inline-flex items-center gap-1 px-3 py-1 text-sm text-white bg-blue-600 rounded hover:bg-blue-700 transition"
            >
              <FiPlus /> Add
            </button>
          )}
        </div>
        {excelTemplates.length > 0 ? renderTable(excelTemplates) : <p className="text-gray-400">No Excel templates available.</p>}
      </section>

      {/* Inspection Plan Templates Section */}
      <section>
        <div className="flex justify-between items-center mb-4">
          <h2 className="text-2xl font-bold text-gray-900">Inspection Plan Templates</h2>
          {userProfile?.position === 'rbi_lead' && (
            <button
              onClick={() => handleCreateClick('inspection')}
              className="inline-flex items-center gap-1 px-3 py-1 text-sm text-white bg-blue-600 rounded hover:bg-blue-700 transition"
            >
              <FiPlus /> Add
            </button>
          )}
        </div>
        {inspectionTemplates.length > 0 ? renderTable(inspectionTemplates) : <p className="text-gray-400">No inspection plan templates available.</p>}
      </section>

      {/* Modal for creating template */}
      {creatingType && (
        <div className="fixed inset-0 flex items-center justify-center bg-black bg-opacity-50 z-50">
          <div className="bg-white p-6 rounded shadow-md w-96">
            <h3 className="text-lg font-bold mb-4">Create {creatingType === 'excel' ? 'Excel' : 'Inspection Plan'} Template</h3>
            <input
              type="text"
              placeholder="Template Name"
              value={newTemplateName}
              onChange={e => setNewTemplateName(e.target.value)}
              className="w-full border px-3 py-2 rounded mb-4"
            />
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setCreatingType(null)}
                className="px-4 py-2 rounded bg-gray-300"
              >
                Cancel
              </button>
              <button
                onClick={handleCreateSubmit}
                className="px-4 py-2 rounded bg-blue-600 text-white"
              >
                Create
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
