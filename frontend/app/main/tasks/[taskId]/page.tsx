'use client';

import { useEffect, useState, useRef, DragEvent, ChangeEvent } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import type { CreateTaskResponse, UserProfile, PdfItem } from '@/lib/types';

type LocalPdfItem = PdfItem & {
  file?: File;
  previewUrl?: string;
};

export default function TaskDetailPage() {
  const { taskId } = useParams();
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [insertingToSlide, setInsertingToSlide] = useState(false);
  const [task, setTask] = useState<CreateTaskResponse['task'] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [userMap, setUserMap] = useState<Record<string, string>>({});
  const [pdfs, setPdfs] = useState<LocalPdfItem[]>([]);
  const [dragActive, setDragActive] = useState(false);
  const [uploadingCount, setUploadingCount] = useState(0);
  const [extractingCount, setExtractingCount] = useState(0);

  // Modal
  const [previewIndex, setPreviewIndex] = useState<number | null>(null);
  const [modalSize, setModalSize] = useState({ width: 1200, height:700 });
  const resizingRef = useRef<boolean>(false);
  const lastPos = useRef({ x: 0, y: 0 });

  // Extraction results modal
  const [showExtractionResults, setShowExtractionResults] = useState(false);
  const [selectedExtraction, setSelectedExtraction] = useState<any>(null);

  // Fetch task details and PDFs
  useEffect(() => {
    const fetchTask = async () => {
      try {
        setLoading(true);
        const response = await api.tasks.listUserTasks();
        const foundTask = response.tasks.find((t) => t.taskId === taskId);
        if (!foundTask) {
          setError('Task not found');
        } else {
          setTask(foundTask);
          // Load existing PDFs
          await loadPdfs();
        }
      } catch (err) {
        console.error(err);
        setError('Failed to load task');
      } finally {
        setLoading(false);
      }
    };
    fetchTask();
  }, [taskId]);

  // Load existing PDFs from backend
  const loadPdfs = async () => {
    if (!taskId || typeof taskId !== 'string') return;
    
    try {
      const response = await api.tasks.listPdfs(taskId);
      const loadedPdfs: LocalPdfItem[] = response.pdfs.map(pdf => {
        // Convert Google Drive URL to embeddable preview URL
        let previewUrl = pdf.url;
        if (pdf.url && pdf.url.includes('drive.google.com')) {
          // Extract file ID from Google Drive URL
          const fileIdMatch = pdf.url.match(/\/d\/([^\/]+)/);
          if (fileIdMatch && fileIdMatch[1]) {
            const fileId = fileIdMatch[1];
            previewUrl = `https://drive.google.com/file/d/${fileId}/preview`;
          }
        }
        
        return {
          ...pdf,
          url: previewUrl, // Use converted preview URL
          status: pdf.status || 'pending',
          extractedData: pdf.extractedData || [],
          selected: false,
        };
      });
      setPdfs(loadedPdfs);
    } catch (err) {
      console.error('Failed to load PDFs:', err);
    }
  };

  // Upload a single PDF to backend
  const uploadPdf = async (file: File): Promise<{ success: boolean; pdf?: LocalPdfItem; error?: string; isDuplicate?: boolean }> => {
    if (!taskId || typeof taskId !== 'string') return { success: false, error: 'Invalid task ID' };

    try {
      const response = await api.tasks.uploadPdf(taskId, file);
      
      return {
        success: true,
        pdf: {
          fileId: response.pdf.fileId,
          fileName: response.pdf.fileName,
          url: response.pdf.url,
          thumbnail: response.pdf.thumbnail,
          createdAt: response.pdf.createdAt,
          status: 'pending',
          extractedData: [],
          selected: true,
          previewUrl: URL.createObjectURL(file),
        }
      };
    } catch (err: any) {
      console.error(`Failed to upload ${file.name}:`, err);
      
      // Check if it's a duplicate error
      const errorMessage = err.message || String(err);
      const isDuplicate = errorMessage.includes('already exists');
      
      return { 
        success: false, 
        error: errorMessage,
        isDuplicate 
      };
    }
  };

  // Handle PDF file selection
  const handlePdfUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files) return;
    
    const files = Array.from(e.target.files).filter(f => f.type === 'application/pdf');
    
    if (files.length === 0) {
      alert('Please select PDF files only');
      return;
    }

    // Add temporary items with uploading status
    const tempPdfs: LocalPdfItem[] = files.map(f => ({
      fileId: `temp-${Date.now()}-${Math.random()}`,
      fileName: f.name,
      status: 'uploading',
      extractedData: [],
      selected: true,
      file: f,
      previewUrl: URL.createObjectURL(f),
    }));
    
    setPdfs(prev => [...prev, ...tempPdfs]);
    setUploadingCount(files.length);

    // Upload files in parallel
    const uploadPromises = files.map(file => uploadPdf(file));
    const results = await Promise.all(uploadPromises);
    
    // Categorize results
    const successful: LocalPdfItem[] = [];
    const duplicates: string[] = [];
    const failed: string[] = [];
    
    results.forEach((result, index) => {
      if (result.success && result.pdf) {
        successful.push(result.pdf);
      } else if (result.isDuplicate) {
        duplicates.push(files[index].name);
      } else {
        failed.push(files[index].name);
      }
    });
    
    // Remove temp items and add successfully uploaded ones
    setPdfs(prev => {
      const withoutTemp = prev.filter(p => p.status !== 'uploading');
      return [...withoutTemp, ...successful];
    });
    
    setUploadingCount(0);
    
    // Show summary message
    const messages: string[] = [];
    if (successful.length > 0) {
      messages.push(`✅ ${successful.length} file(s) uploaded successfully`);
    }
    if (duplicates.length > 0) {
      messages.push(`⚠️ ${duplicates.length} duplicate(s) skipped: ${duplicates.join(', ')}`);
    }
    if (failed.length > 0) {
      messages.push(`❌ ${failed.length} file(s) failed to upload`);
    }
    
    if (messages.length > 0) {
      alert(messages.join('\n'));
    }
    
    // Reset file input
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  // Drag-and-drop handlers
  const handleDragOver = (e: DragEvent<HTMLDivElement>) => { 
    e.preventDefault(); 
    setDragActive(true); 
  };
  
  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => { 
    e.preventDefault(); 
    setDragActive(false); 
  };
  
  const handleDrop = async (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragActive(false);
    
    const files = Array.from(e.dataTransfer.files).filter(f => f.type === 'application/pdf');
    
    if (files.length === 0) {
      alert('Please drop PDF files only');
      return;
    }

    // Add temporary items with uploading status
    const tempPdfs: LocalPdfItem[] = files.map(f => ({
      fileId: `temp-${Date.now()}-${Math.random()}`,
      fileName: f.name,
      status: 'uploading',
      extractedData: [],
      selected: true,
      file: f,
      previewUrl: URL.createObjectURL(f),
    }));
    
    setPdfs(prev => [...prev, ...tempPdfs]);
    setUploadingCount(files.length);

    // Upload files in parallel
    const uploadPromises = files.map(file => uploadPdf(file));
    const results = await Promise.all(uploadPromises);
    
    // Categorize results
    const successful: LocalPdfItem[] = [];
    const duplicates: string[] = [];
    const failed: string[] = [];
    
    results.forEach((result, index) => {
      if (result.success && result.pdf) {
        successful.push(result.pdf);
      } else if (result.isDuplicate) {
        duplicates.push(files[index].name);
      } else {
        failed.push(files[index].name);
      }
    });
    
    // Remove temp items and add successfully uploaded ones
    setPdfs(prev => {
      const withoutTemp = prev.filter(p => p.status !== 'uploading');
      return [...withoutTemp, ...successful];
    });
    
    setUploadingCount(0);
    
    // Show summary message
    const messages: string[] = [];
    if (successful.length > 0) {
      messages.push(`✅ ${successful.length} file(s) uploaded successfully`);
    }
    if (duplicates.length > 0) {
      messages.push(`⚠️ ${duplicates.length} duplicate(s) skipped: ${duplicates.join(', ')}`);
    }
    if (failed.length > 0) {
      messages.push(`❌ ${failed.length} file(s) failed to upload`);
    }
    
    if (messages.length > 0) {
      alert(messages.join('\n'));
    }
  };

  // Select all / deselect all
  const toggleSelectAll = (checked: boolean) => {
    setPdfs(prev => prev.map(p => 
      p.status === 'pending' || p.status === 'extracted' ? { ...p, selected: checked } : p
    ));
  };

  // Remove selected PDFs
  const handleRemoveSelected = async () => {
    if (!taskId || typeof taskId !== 'string') return;
    
    const selectedPdfs = pdfs.filter(p => p.selected);
    
    if (selectedPdfs.length === 0) {
      alert('No PDFs selected for removal');
      return;
    }

    if (!confirm(`Are you sure you want to delete ${selectedPdfs.length} PDF(s)?`)) {
      return;
    }

    // Remove from UI immediately
    const newPdfs = pdfs.filter(p => !p.selected);
    pdfs.forEach(p => { 
      if (p.selected && p.previewUrl) {
        URL.revokeObjectURL(p.previewUrl); 
      }
    });
    setPdfs(newPdfs);

    // Delete from Firestore
    try {
      const deletePromises = selectedPdfs.map(pdf =>
        api.tasks.deletePdf(taskId, pdf.fileId)
      );
      
      await Promise.all(deletePromises);
    } catch (err) {
      console.error('Failed to delete PDF metadata:', err);
      alert('Some PDFs failed to delete from the database. The files may still exist in Google Drive.');
    }
  };

  // Extract selected PDFs using Gemini AI
  const handleExtractSelected = async () => {
    if (!taskId || typeof taskId !== 'string') return;

    // ✅ Check BEFORE filtering
    console.log('📊 All PDFs:', pdfs.map(p => ({ 
      name: p.fileName, 
       selected: p.selected, 
      status: p.status 
    })));

    // ✅ Only selected PDFs with status 'pending'
    const selectedPdfs = pdfs.filter((p) => p.selected && (p.status === 'pending'||p.status === 'extracted'));
    // ✅ Check AFTER filtering
    console.log('✅ Filtered selectedPdfs:', selectedPdfs.length);
    console.log('📋 Files:', selectedPdfs.map(p => p.fileName));

    if (selectedPdfs.length === 0) {
      alert('No pending PDFs selected for extraction');
      return;
    }

    if (!task || !task.sheet || !task.sheet.id) {
      alert('Sheet ID not found in task data');
      return;
    }

    const sheetId = task.sheet.id;
    const fileIds = selectedPdfs.map((p) => p.fileId);
    // Show extracting status
    setExtractingCount(selectedPdfs.length);
    setPdfs((prev) =>
      prev.map((p) =>
        p.selected && p.status === 'pending'
          ? { ...p, status: 'uploading' as const }
          : p
      )
    );
    try {
      // -------------------------------
      // SINGLE PDF
      // -------------------------------
      
      if (selectedPdfs.length === 1) {
        const fileId = fileIds[0];
        const response = await api.tasks.extractSinglePdf(taskId, fileId, sheetId);

        if (response.extractedData) {
          setPdfs((prev) =>
            prev.map((p) =>
              p.fileId === fileId
                ? { ...p, status: 'extracted' as const, extractedData: response.extractedData }
                : p
            )
          );
          alert('✅ PDF extracted successfully');
        } else {
          setPdfs((prev) =>
            prev.map((p) =>
              p.fileId === fileId ? { ...p, status: 'pending' as const } : p
            )
          );
          alert('❌ PDF extraction failed');
        }
        return; // exit after single PDF
      }
    // -------------------------------
    // MULTIPLE PDFs (batch processing)
    // -------------------------------
      const BATCH_SIZE = 2;
      const batches: string[][] = [];
      for (let i = 0; i < fileIds.length; i += BATCH_SIZE) {
        batches.push(fileIds.slice(i, i + BATCH_SIZE));
      }

      let totalSuccessful = 0;
      let totalFailed = 0;

      for (let i = 0; i < batches.length; i++) {
        const batch = batches[i];

        try {
          const response = await api.tasks.extractMultiplePdfs(taskId, batch, sheetId);

          response.results.forEach((result) => {
            if (!result.extraction_result) return;

            setPdfs((prev) =>
              prev.map((p) =>
                p.fileId === result.file_id
                  ? {
                      ...p,
                      status: result.extraction_result.success ? 'extracted' as const : 'pending' as const,
                      extractedData: result.extraction_result.success ? result.extraction_result.data : p.extractedData,
                    }
                  : p
              )
            );
          });

          totalSuccessful += response.summary.successful;
          totalFailed += response.summary.failed;
        } catch (batchError: any) {
          console.error(`Batch ${i + 1} failed:`, batchError);

          setPdfs((prev) =>
            prev.map((p) =>
              batch.includes(p.fileId) ? { ...p, status: 'pending' as const } : p
            )
          );

          totalFailed += batch.length;
        }
      }

      const messages: string[] = [];
      if (totalSuccessful > 0) messages.push(`✅ ${totalSuccessful} file(s) extracted successfully`);
      if (totalFailed > 0) messages.push(`❌ ${totalFailed} file(s) failed to extract`);
      alert(messages.join('\n'));
    } catch (err: any) {
      console.error('Failed to extract PDFs:', err);
      alert(`Extraction failed: ${err.message || 'Unknown error'}`);

      setPdfs((prev) =>
        prev.map((p) =>
          fileIds.includes(p.fileId) ? { ...p, status: 'pending' as const } : p
        )
      );
    } finally {
      setExtractingCount(0);
    }
  };

  // View extraction results
  const handleViewExtraction = (pdf: LocalPdfItem) => {
    if (pdf.extractedData) {
      setSelectedExtraction({
        fileName: pdf.fileName,
        data: pdf.extractedData
      });
      setShowExtractionResults(true);
    }
  };

  // Recursive JSON viewer component
 // Custom Equipment Data Viewer
// Custom Equipment Data Viewer
const EquipmentDataViewer = ({ data }: { data: any[] }) => {
  if (!Array.isArray(data) || data.length === 0) {
    return <div className="text-gray-500 italic">No data available</div>;
  }

  // Get header info from first item
  const firstItem = data[0];
  const equipmentNo = firstItem['EQUIPMENT NO.'] || '';
  const equipmentDesc = firstItem['EQUIPMENT DESCRIPTION'] || '';
  const no = firstItem['NO.'] || '';
  const pmtNo = firstItem['PMT NO.'] || '';

  return (
    <div className="space-y-4">
      {/* Header Information */}
      <div className="bg-blue-50 border border-blue-200 rounded-lg p-4">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <span className="text-xs font-semibold text-gray-600 uppercase">No.</span>
            <p className="text-sm font-bold text-gray-900">{no || 'N/A'}</p>
          </div>
          <div>
            <span className="text-xs font-semibold text-gray-600 uppercase">Equipment No.</span>
            <p className="text-sm font-bold text-gray-900">{equipmentNo || 'N/A'}</p>
          </div>
          <div className="col-span-2">
            <span className="text-xs font-semibold text-gray-600 uppercase">PMT No.</span>
            <p className="text-sm font-bold text-gray-900">{pmtNo || 'N/A'}</p>
          </div>
          <div className="col-span-2">
            <span className="text-xs font-semibold text-gray-600 uppercase">Description</span>
            <p className="text-sm font-bold text-gray-900">{equipmentDesc || 'N/A'}</p>
          </div>
        </div>
      </div>

      {/* Parts Data */}
      <div className="space-y-3">
        <h4 className="font-bold text-gray-700 text-sm uppercase tracking-wide">Parts Details</h4>
        {data.map((item, idx) => (
          <div key={idx} className="bg-white border border-gray-300 rounded-lg p-4 shadow-sm">
            <div className="bg-indigo-100 px-3 py-2 rounded-t-lg -mx-4 -mt-4 mb-3">
              <h5 className="font-bold text-indigo-900">{item['PARTS'] || `Part ${idx + 1}`}</h5>
            </div>
            
            <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
              {/* PHASE */}
              <div>
                <span className="font-semibold text-gray-600">Phase:</span>
                <span className="ml-2 text-gray-900">{item['PHASE'] || 'N/A'}</span>
              </div>
              
              {/* FLUID */}
              <div>
                <span className="font-semibold text-gray-600">Fluid:</span>
                <span className="ml-2 text-gray-900">{item['FLUID'] || 'N/A'}</span>
              </div>
              
              {/* MATERIAL INFORMATION */}
              <div className="col-span-2 border-t pt-2 mt-1">
                <span className="font-semibold text-gray-700">Material Information</span>
              </div>
              <div>
                <span className="font-semibold text-gray-600">Type:</span>
                <span className="ml-2 text-gray-900">{item['MATERIAL INFORMATION TYPE'] || 'N/A'}</span>
              </div>
              <div>
                <span className="font-semibold text-gray-600">Spec.:</span>
                <span className="ml-2 text-gray-900">{item['MATERIAL INFORMATION SPEC.'] || 'N/A'}</span>
              </div>
              <div className="col-span-2">
                <span className="font-semibold text-gray-600">Grade:</span>
                <span className="ml-2 text-gray-900">{item['MATERIAL INFORMATION GRADE'] || 'N/A'}</span>
              </div>
              
              {/* INSULATION */}
              <div className="col-span-2">
                <span className="font-semibold text-gray-600">Insulation (yes/No):</span>
                <span className="ml-2 text-gray-900">{item['INSULATION (yes/No)'] || 'N/A'}</span>
              </div>
              
              {/* DESIGN */}
              <div className="col-span-2 border-t pt-2 mt-1">
                <span className="font-semibold text-gray-700">Design</span>
              </div>
              <div>
                <span className="font-semibold text-gray-600">Temp. (°C):</span>
                <span className="ml-2 text-gray-900">{item['DESIGN TEMP.  (°C)'] || 'N/A'}</span>
              </div>
              <div>
                <span className="font-semibold text-gray-600">Pressure (Mpa):</span>
                <span className="ml-2 text-gray-900">{item['DESIGN PRESSURE (Mpa)'] || 'N/A'}</span>
              </div>
              
              {/* OPERATING */}
              <div className="col-span-2 border-t pt-2 mt-1">
                <span className="font-semibold text-gray-700">Operating</span>
              </div>
              <div>
                <span className="font-semibold text-gray-600">Temp. (°C):</span>
                <span className="ml-2 text-gray-900">{item['OPERATING TEMP.  (°C)'] || 'N/A'}</span>
              </div>
              <div>
                <span className="font-semibold text-gray-600">Pressure (Mpa):</span>
                <span className="ml-2 text-gray-900">{item['OPERATING PRESSURE (Mpa)'] || 'N/A'}</span>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

  // Copy data to clipboard
  const copyToClipboard = (data: any) => {
    const jsonString = JSON.stringify(data, null, 2);
    navigator.clipboard.writeText(jsonString).then(() => {
      alert('✅ Data copied to clipboard!');
    }).catch(err => {
      console.error('Failed to copy:', err);
      alert('❌ Failed to copy data');
    });
  };


  // Insert data to Google Sheet
  const handleInsertToSheet = async () => {
    if (!taskId || typeof taskId !== 'string') return;
  
    const selected = pdfs.filter(p => p.selected && p.status === 'extracted');
  
    if (selected.length === 0) {
      alert('No extracted data selected for Sheet insertion.');
      return;
   }

    // Get sheet ID from task
    if (!task || !task.sheet || !task.sheet.id) {
     alert('Sheet ID not found in task data');
      return;
  }

    const fileIds = selected.map(p => p.fileId);
    const sheetId = task.sheet.id;
    if (!confirm(`Insert data from ${selected.length} PDF(s) to Google Sheet?\n\nThis will update ${selected.length} equipment rows in the sheet.`)) {
      return;
   }

   try {
     // Show loading state (optional)
     const loadingMessage = `Inserting data from ${selected.length} PDF(s)...`;
     console.log(loadingMessage);

     // Call API
      const response = await api.tasks.insertToSheet(taskId, fileIds, sheetId);
    

       // ✅ UPDATE LOCAL STATE: Change status to 'completed' and deselect
      setPdfs(prev =>
        prev.map(p =>
          fileIds.includes(p.fileId)
            ? { ...p, status: 'completed' as const, selected: false }  // ✅ Mark as completed and deselect
            : p
        )
      );
      // Success!
      alert(`✅ ${response.message}\n\n📊 Details:\n- Rows updated: ${response.rows_updated || 0}\n- Cells updated: ${response.cells_updated || 0}`);
    
    } catch (err: any) {
     console.error('Failed to insert to sheet:', err);
     alert(`❌ Failed to insert to sheet:\n\n${err.message || 'Unknown error'}`);
    }
  };

  const handleInsertToSlide = async () => {
    if (!task?.sheet?.id || !task.slide?.id) return alert('Sheet or Slide ID missing');
    
    try {
      setInsertingToSlide(true);
      const result = await api.tasks.insertDataToSlide(task.slide.id, task.sheet.id, 0);
      if (result.success) {
        alert('✅ Data inserted to Slide successfully');
      } else {
        alert('❌ Data insertion to Slide failed');
      } 
    } catch (err: any) {
      console.error(err);
      alert(`❌ Error inserting Inspection Plan: ${err.error || err}`);
    } finally {
      setInsertingToSlide(false);  // ✅ Add this
    }
  };

  // Preview modal
  const openPreview = () => {
    const index = pdfs.findIndex(p => p.selected);
    if (index >= 0) setPreviewIndex(index);
    else alert('Select at least one PDF to preview.');
  };
  
  const closePreview = () => setPreviewIndex(null);
  
  const prevPreview = () => { 
    if (previewIndex === null) return; 
    setPreviewIndex(prev => (prev! > 0 ? prev! - 1 : prev)); 
  };
  
  const nextPreview = () => { 
    if (previewIndex === null) return; 
    setPreviewIndex(prev => (prev! < pdfs.length - 1 ? prev! + 1 : prev)); 
  };

  // Resize modal handlers
  const startResize = (e: React.MouseEvent) => { 
    resizingRef.current = true; 
    lastPos.current = { x: e.clientX, y: e.clientY }; 
  };
  
  const stopResize = () => { 
    resizingRef.current = false; 
  };
  
  const handleResize = (e: MouseEvent) => {
    if (!resizingRef.current) return;
    const dx = e.clientX - lastPos.current.x;
    const dy = e.clientY - lastPos.current.y;
    setModalSize(prev => ({ 
      width: Math.max(600, prev.width + dx), 
      height: Math.max(400, prev.height + dy) 
    }));
    lastPos.current = { x: e.clientX, y: e.clientY };
  };

  useEffect(() => {
    window.addEventListener('mousemove', handleResize);
    window.addEventListener('mouseup', stopResize);
    return () => {
      window.removeEventListener('mousemove', handleResize);
      window.removeEventListener('mouseup', stopResize);
    };
  }, []);

  if (loading) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-slate-50 via-blue-50 to-indigo-50 flex items-center justify-center">
        <div className="text-center">
          <div className="inline-block animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600 mb-4"></div>
          <p className="text-gray-600 font-medium">Loading task...</p>
        </div>
      </div>
    );
  }
  
  if (error) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-slate-50 via-blue-50 to-indigo-50 flex items-center justify-center">
        <div className="bg-white shadow-xl rounded-2xl p-8 max-w-md">
          <div className="text-red-500 text-5xl mb-4">⚠️</div>
          <p className="text-red-600 text-lg font-semibold">{error}</p>
        </div>
      </div>
    );
  }
  
  if (!task) return null;

  const getStatusBadge = (status: string) => {
    const badges: Record<string, { bg: string; text: string; icon: string }> = {
      pending: { bg: 'bg-yellow-100', text: 'text-yellow-800', icon: '⏳' },
      uploading: { bg: 'bg-blue-100', text: 'text-blue-800', icon: '📤' },
      extracted: { bg: 'bg-green-100', text: 'text-green-800', icon: '✅' },
      completed: { bg: 'bg-purple-100', text: 'text-purple-800', icon: '🎉' },
    };
    const badge = badges[status] || badges.pending;
    return (
      <span className={`inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-semibold ${badge.bg} ${badge.text}`}>
        <span>{badge.icon}</span>
        <span className="capitalize">{status}</span>
      </span>
    );
  };

  return (
  <div className="max-w-5xl mx-auto py-8">
    {/* Header */}
    <div className="mb-4 flex justify-between items-center">
      <h2 className="text-2xl font-bold">{task.taskName}</h2>
      <button onClick={() => router.back()} className="px-3 py-1 bg-gray-300 rounded hover:bg-gray-400">Back</button>
    </div>

    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
      {/* Left Column - Task Details */}
      <div className="lg:col-span-1">
        <div className="bg-white shadow rounded-lg p-6 space-y-4">
          <h3 className="text-lg font-semibold border-b pb-2">Task Details</h3>
          <p><strong>Start Date:</strong> {task.startDate}</p>
          <p><strong>Due Date:</strong> {task.dueDate}</p>
          <p><strong>Status:</strong> {task.status}</p>
          <p><strong>Created By:</strong> {userMap[task.createdBy] || task.createdBy}</p>
          <p><strong>Members:</strong> {task.members.map(email => userMap[email] || email).join(', ')}</p>

          {/* Open Sheet / Slide buttons */}
          <div className="space-y-2 pt-4 border-t">
            <a href={task.sheet.url} target="_blank" className="block w-full px-3 py-2 bg-green-500 text-white rounded hover:bg-green-600 text-center">
              Open Sheet
            </a>
            <a href={task.slide.url} target="_blank" className="block w-full px-3 py-2 bg-orange-500 text-white rounded hover:bg-purple-600 text-center">
              Open Slide
            </a>
            <button onClick={handleInsertToSlide} className="w-full px-3 py-2 bg-orange-700 text-white rounded hover:bg-purple-800">
              Update Slide
            </button>
          </div>
        </div>

        {/* Upload Status */}
        {uploadingCount > 0 && (
          <div className="mt-4 p-3 bg-blue-50 border border-blue-200 rounded">
            <p className="text-blue-700">Uploading {uploadingCount} file{uploadingCount > 1 ? 's' : ''}...</p>
          </div>
        )}

        {/* Extraction Status */}
        {extractingCount > 0 && (
          <div className="mt-4 p-3 bg-yellow-50 border border-yellow-200 rounded">
            <p className="text-yellow-700">Extracting data from {extractingCount} file{extractingCount > 1 ? 's' : ''}... This may take a moment.</p>
          </div>
        )}

        {/* Extraction Status */}
        {insertingToSlide && (
          <div className="mt-4 p-3 bg-yellow-50 border border-yellow-200 rounded">
            <p className="text-yellow-700">Updating data to Slide... Please wait.</p>
          </div>
        )}
        
      </div>

      {/* Right Column - PDF Management */}
      <div className="lg:col-span-2 space-y-6">
        {/* Drag & Drop */}
        <div className="bg-white shadow rounded-lg p-6">
          <div 
            onDragOver={handleDragOver} 
            onDragLeave={handleDragLeave} 
            onDrop={handleDrop} 
            className={`p-6 border-2 border-dashed rounded text-center cursor-pointer ${dragActive ? 'border-blue-400 bg-blue-50' : 'border-gray-300'}`}
          >
            <p className="mb-2 text-gray-700">Drag & Drop PDFs here</p>
          </div>

          {/* Select PDF Button */}
          <div className="mt-4">
            <button 
              onClick={() => fileInputRef.current?.click()} 
              className="px-4 py-2 bg-blue-600 text-white rounded hover:bg-blue-700"
              disabled={uploadingCount > 0}
            >
              Select PDF
            </button>
            <input 
              ref={fileInputRef} 
              type="file" 
              accept="application/pdf" 
              multiple 
              onChange={handlePdfUpload} 
              className="hidden" 
            />
          </div>
        </div>

        {/* PDF Management */}
        {pdfs.length > 0 && (
          <div className="bg-white shadow rounded-lg overflow-hidden">
            {/* Action Buttons */}
            <div className="p-4 bg-gray-50 border-b">
              <div className="flex flex-wrap gap-2">
                <button onClick={toggleSelectAll.bind(null, true)} className="px-3 py-1 bg-gray-500 text-white rounded hover:bg-gray-600">Select All</button>
                <button onClick={toggleSelectAll.bind(null, false)} className="px-3 py-1 bg-gray-500 text-white rounded hover:bg-gray-600">Deselect All</button>
                <button onClick={handleExtractSelected} className="px-3 py-1 bg-yellow-500 text-white rounded hover:bg-yellow-600">Extract</button>
                <button onClick={openPreview} className="px-3 py-1 bg-blue-500 text-white rounded hover:bg-blue-600">Preview</button>
                <button onClick={handleInsertToSheet} className="px-3 py-1 bg-green-700 text-white rounded hover:bg-green-800">Insert to Sheet</button>
                <button onClick={handleRemoveSelected} className="px-3 py-1 bg-red-500 text-white rounded hover:bg-red-600">Remove</button>
              </div>
            </div>

            {/* PDF Table */}
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-gray-200">
                <thead className="bg-gray-50">
                  <tr>
                    <th className="px-4 py-2">#</th>
                    <th className="px-4 py-2">File Name</th>
                    <th className="px-4 py-2">Status</th>
                    <th className="px-4 py-2">Select</th>
                    <th className="px-4 py-2">Extracted Data</th>
                  </tr>
                </thead>
                <tbody className="bg-white divide-y divide-gray-200">
                  {pdfs.map((pdf, idx) => (
                    <tr key={pdf.fileId} className={pdf.status === 'uploading' ? 'opacity-50' : pdf.status === 'completed' ? 'bg-green-50' :  ''}>
                      <td className="px-4 py-2">{idx + 1}</td>
                      <td className="px-4 py-2">{pdf.fileName}</td>
                      <td className="px-4 py-2">
                        {pdf.status === 'uploading' ? (
                          <span className="text-blue-600">Uploading...</span>
                        ) : (
                          pdf.status
                        )}
                      </td>
                      <td className="px-4 py-2 text-center">
                        <input 
                          type="checkbox" 
                          checked={pdf.selected || false}
                          disabled={pdf.status === 'uploading' || pdf.status === 'completed'}
                          onChange={() => {
                            const newPdfs = [...pdfs];
                            newPdfs[idx].selected = !newPdfs[idx].selected;
                            setPdfs(newPdfs);
                          }} 
                          className={pdf.status === 'completed' ? 'cursor-not-allowed opacity-50' : ''}
                        />
                      </td>
                      <td className="px-4 py-2">
                        {pdf.status === 'extracted' && pdf.extractedData ? (
                          <button
                            onClick={() => handleViewExtraction(pdf)}
                            className="px-2 py-1 bg-green-500 text-white text-xs rounded hover:bg-green-600"
                          >
                            View Data
                          </button>
                        ) : (
                          <span className="text-gray-400 text-xs">No data</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>

    {/* Preview Modal */}
    {previewIndex !== null && pdfs[previewIndex] && (
      <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
        <div style={{ width: modalSize.width, height: modalSize.height }} className="bg-white rounded shadow-lg flex overflow-hidden relative">
          <iframe 
            src={pdfs[previewIndex].previewUrl || pdfs[previewIndex].url}
            className="w-2/3 h-full border-0"
            title="PDF Preview"
            loading="lazy"
          />
          <div className="w-1/3 p-4 overflow-y-auto border-l bg-gray-50">
            <div className="flex justify-between items-center mb-3">
              <h3 className="font-bold text-lg">Extracted Data</h3>
            </div>
            
            {pdfs[previewIndex].extractedData ? (
              <div className="text-sm">
                <EquipmentDataViewer  data={pdfs[previewIndex].extractedData} />
              </div>
            ) : (
              <div className="text-center py-8">
                <p className="text-gray-400 mb-2">No data extracted</p>
                <p className="text-xs text-gray-500">Select this PDF and click Extract to analyze</p>
              </div>
            )}
          </div>
          <div className="absolute top-2 right-2 flex space-x-2">
            <button onClick={prevPreview} className="px-2 py-1 bg-gray-300 rounded hover:bg-gray-400">Prev</button>
            <button onClick={nextPreview} className="px-2 py-1 bg-gray-300 rounded hover:bg-gray-400">Next</button>
            <button onClick={closePreview} className="px-2 py-1 bg-red-500 text-white rounded hover:bg-red-600">Close</button>
          </div>
          <div 
            onMouseDown={(e) => { resizingRef.current = true; lastPos.current = { x: e.clientX, y: e.clientY }; }} 
            className="absolute bottom-0 right-0 w-4 h-4 bg-gray-400 cursor-se-resize" 
          />
        </div>
      </div>
    )}

    {/* Extraction Results Modal */}
    {showExtractionResults && selectedExtraction && (
      <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
        <div className="bg-white rounded-lg shadow-xl max-w-5xl w-full max-h-[90vh] overflow-hidden flex flex-col">
          {/* Header */}
          <div className="px-6 py-4 border-b bg-gradient-to-r from-blue-50 to-purple-50 flex justify-between items-center">
            <div>
              <h2 className="text-xl font-bold text-gray-800">Extraction Results</h2>
              <p className="text-sm text-gray-600 mt-1">{selectedExtraction.fileName}</p>
            </div>
            <div className="flex space-x-2">
              <button 
                onClick={() => copyToClipboard(selectedExtraction.data)}
                className="px-3 py-1 bg-blue-500 text-white text-sm rounded hover:bg-blue-600 flex items-center gap-1"
                title="Copy all data"
              >
                📋 Copy
              </button>
              <button 
                onClick={() => {
                  const jsonString = JSON.stringify(selectedExtraction.data, null, 2);
                  const blob = new Blob([jsonString], { type: 'application/json' });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = `${selectedExtraction.fileName}_extraction.json`;
                  a.click();
                  URL.revokeObjectURL(url);
                }}
                className="px-3 py-1 bg-green-500 text-white text-sm rounded hover:bg-green-600 flex items-center gap-1"
                title="Download as JSON"
              >
                💾 Download
              </button>
              <button 
                onClick={() => setShowExtractionResults(false)}
                className="px-3 py-1 bg-red-500 text-white text-sm rounded hover:bg-red-600"
              >
                ✕ Close
              </button>
            </div>
          </div>

          {/* Content */}
          <div className="p-6 overflow-y-auto flex-1 bg-gray-50">
            <div className="bg-white rounded-lg border border-gray-200 p-6 shadow-sm">
              <EquipmentDataViewer  data={selectedExtraction.data} />
            </div>

            {/* View Options */}
            <div className="mt-6">
              <details className="bg-white rounded-lg border border-gray-200 shadow-sm">
                <summary className="px-4 py-3 cursor-pointer font-medium text-gray-700 hover:bg-gray-50 rounded-lg flex justify-between items-center">
                  <span>📄 View Raw JSON</span>
                  <span className="text-xs text-gray-500">Click to expand</span>
                </summary>
                <div className="px-4 pb-4 pt-2">
                  <pre className="p-4 bg-gray-900 text-green-400 rounded-lg text-xs overflow-x-auto font-mono">
{JSON.stringify(selectedExtraction.data, null, 2)}
                  </pre>
                </div>
              </details>
            </div>

            {/* Help Text */}
            <div className="mt-4 p-3 bg-blue-50 border border-blue-200 rounded-lg">
              <p className="text-xs text-blue-800">
                <strong>💡 Tip:</strong> Use the Copy button to paste this data elsewhere, or Download to save as a JSON file.
              </p>
            </div>
          </div>
        </div>
      </div>
    )}
  </div>
);
}